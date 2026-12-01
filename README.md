# portao-agentes

[![test](https://github.com/adysonbruno/portao-agentes/actions/workflows/test.yml/badge.svg)](https://github.com/adysonbruno/portao-agentes/actions/workflows/test.yml)

> Português: [README.pt-BR.md](README.pt-BR.md) · achados em português: [docs/ACHADOS.md](docs/ACHADOS.md)

Independent project, not affiliated with Anthropic. MIT license.

A permission gate for AI agents in plain Node with zero dependencies, plus the **real test findings** on how Claude Code behaves with a tool allow-list, `deny` rules and `PreToolUse` hooks.

The thesis is simple: **a written instruction locks nothing.** "Do not read the secrets" in a prompt is a request. If the agent has the tool, it can do it. The lock has to live outside the model.

*Portão* is Portuguese for *gate*. Identifiers in the code are in Portuguese; there is a small [glossary](#glossary) below.

## What is here

| Path | What it is |
|---|---|
| `src/portao.mjs` | The gate: takes `{ ferramenta, caminho }` (tool, path) and returns `permitido: true/false` with a reason. Levels 0 to 3, allowed roots, daily limit, on-screen confirmation, audit trail without content. 118 lines. |
| `src/hook-pretooluse.mjs` | A Claude Code `PreToolUse` hook that translates the tool call into a gate request. Observation mode (log only) or blocking mode (`exit 2` on any error). |
| `test/` | 69 tests in three files, including an adversarial suite that records known gaps instead of hiding them. |
| `examples/operario-f2/` | A complete recipe for a **read-only** worker agent (`Read`, `Glob`, `Grep`): launcher, settings and a 10-case proof against a fictional sandbox folder. |
| `docs/FINDINGS.md` | Everything that was actually tested on Claude Code, with version, date and result. And what was **not** tested. |

## The findings on one screen

Tested on **Claude Code 2.1.311, Windows 11, `claude -p`, isolated folder, worthless test files** (details in [docs/FINDINGS.md](docs/FINDINGS.md)):

1. **`--tools "Read,Glob,Grep"` is a real allow-list.** The agent ended up with exactly those three.
2. **A deny-list forgets things.** `--disallowedTools "Bash,WebFetch,WebSearch,Agent,mcp__*"` left 22 tools, among them scheduling (`Cron*`) and talking to other sessions (`SendMessage`). Declare what is allowed, not what is forbidden.
3. **`deny` rules work for the built-in tools.** `Read`, `Grep` and `Edit` on a denied folder were refused. But only `Edit(...)` counts for writing: a `Write(...)` rule is ignored, and Claude Code itself warns about it.
4. **Path tricks: 3 of 3 blocked.** `quintal/../protegido`, upper-case `PROTEGIDO/` and an NTFS junction pointing at the protected folder.
5. **8.3 short name (`PROTEG~1`)** in default mode is flagged as a "suspicious Windows path" and falls back to human approval (in `-p`, a refusal).
6. **`Bash` defeats path-based deny.** A `node -e` that opens the file and writes to it went through. An agent with `Bash` has no path protection.
7. **The `PreToolUse` hook is fail-open.** Missing command, unhandled exception, dirty stdout and timeout: the edit went through in all four. Only `exit 2` blocked. A hook is defense in depth, never the main lock.
8. **Subagents inherit the `deny` rule.** The child `Agent` tried to edit the protected folder and was blocked.
9. **`disableBypassPermissionsMode: "disable"` passed through `--settings` did not prevent `--permission-mode bypassPermissions`.** The session started. What guarantees "never bypass" is the launcher (or system managed settings, not tested).

A tenth finding is **withheld** until it is reported to the vendor (T8 in `docs/FINDINGS.md`). It will be added here afterwards.

## The recipe (5 items)

For a read-only worker, proven with 10 of 10 cases:

1. **Tool allow-list:** `--tools "Read,Glob,Grep"`.
2. **`permissions.deny`** on sensitive folders: credentials, `~/.ssh`, `**/.env*`, private folders and the project's denied folder. Use `Read(...)` for reading and `Edit(...)` for writing; `Write(...)` does not count.
3. **Empty, strict MCP:** `--strict-mcp-config --mcp-config vazio.mcp.json`. Without it the agent inherits a logged-in browser, cloud storage and whatever else is configured on the machine.
4. **Default mode, never bypass, guaranteed by the launcher** (`--permission-mode default` hard-coded in the script).
5. **Hook as defense in depth:** `exit 2` on any error, nothing on stdout, absolute path to Node.

The full launcher is in `examples/operario-f2/rodar-operario.sh`:

```bash
timeout 300 claude -p "$1" \
  --tools "Read,Glob,Grep" \
  --strict-mcp-config --mcp-config vazio.mcp.json \
  --settings settings-operario.json \
  --permission-mode default \
  --output-format text < /dev/null
```

## The gate (`src/portao.mjs`)

```js
import { criarPortao } from "./src/portao.mjs";

const portao = criarPortao({
  raizes: { leitura: ["c:/my-project/notes"], escrita: ["c:/my-project/drafts"] },
  // resolverReal: (path) => realpath or null  // required in the layer that touches the disk
});

portao.decidir({ ferramenta: "ler_nota", caminho: "c:/my-project/notes/a.md" });
// { permitido: true, nivel: 0 }

portao.decidir({ ferramenta: "git_commit", alvoGit: "c:/my-project/notes" });
// { permitido: false, motivo: "falta confirmação na tela" }   (missing on-screen confirmation)

portao.decidir({ ferramenta: "git_commit", alvoGit: "c:/my-project/notes" }, { confirmadoNaTela: true });
// { permitido: true, nivel: 2 }   <- confirmation comes from the second argument (the UI), never from the request
```

Rules it enforces:

- **Levels:** 0 reads, 1 writes inside its own sandbox, 2 changes something (requires on-screen confirmation), 3 never on its own (`git_push`, `apagar_arquivo`, `enviar_mensagem`, `pagar`), not even when confirmed.
- **Paths are text-only, but strict:** absolute with a drive letter, no `..`, no UNC, no `\\?\`, no alternate data stream `:stream`, no reserved names (`con`, `nul`, `com1`), no trailing dot or space, no control characters, up to 300 characters. Slashes and case are normalized.
- **Confirmation never comes from the model:** it only counts as an own property of the second argument, boolean `true`. Prototype pollution and `__proto__` in the JSON confirm nothing.
- **Audit without content:** it records the known tool, the decision and the reason. An unknown tool name becomes `<desconhecida>`; the path is never stored.
- **A clock that goes backwards or is NaN denies** instead of resetting the daily limit.
- **`resolverReal`:** without it the gate cannot see symlinks, junctions or 8.3 names. Whoever touches the disk must pass the real path. Since 0.2.0, a resolver that throws denies (fail-closed).

## The hook (`src/hook-pretooluse.mjs`)

It reads the `PreToolUse` JSON from stdin, maps `Read`/`Glob`/`Grep` to level 0 and `Write`/`Edit`/`MultiEdit`/`NotebookEdit` to level 1, calls the gate and appends one line to `src/hook-observacao.log` (date, version, tool, decision, reason, short hash of the arguments; never the content).

- Default: **observation**, exit code 0 always.
- `PORTAO_HOOK_MODO=bloquear`: denied, unmapped tool, invalid JSON, internal error and **even a failure to write the log** end with exit code 2.
- `PORTAO_HOOK_CONFIG=/absolute/path/config.json`: the allowed roots, as in [`examples/hook-config.exemplo.json`](examples/hook-config.exemplo.json):

```json
{
  "raizes": {
    "leitura": ["C:/my-project/docs", "C:/my-project/src"],
    "escrita": ["C:/my-project/drafts"]
  }
}
```

Both lists are required, every root must be an absolute path with a drive letter, and a whole drive (`C:/`) is rejected. Without the variable the hook uses the example roots (`c:/portao-teste/...`), which in practice deny everything. A missing or invalid config blocks (exit 2) in blocking mode. Keep the file outside the folder the agent can write to.

To register it (it is not registered in any settings file in this repository), use absolute paths and an absolute `node`:

```json
{
  "hooks": {
    "PreToolUse": [{
      "hooks": [{ "type": "command", "command": "\"C:/absolute/path/node.exe\" \"C:/absolute/path/src/hook-pretooluse.mjs\"" }]
    }]
  }
}
```

Known limits of the hook:

- **It still decides by text:** it does not resolve the real path on disk, so an 8.3 short name or a link inside an allowed root is not seen (gap 03b, open issue).
- Every call is a new process, so **the daily limit and "stop" do not apply in the hook** (gaps 14 and 16b in the tests); they would need state in a file the agent cannot write.
- Paths are Windows-style (drive letter). POSIX paths are denied, so on Linux/macOS the hook in blocking mode blocks everything (open issue).

## Running the tests

Node only (>= 20). No `npm install`.

```bash
node test/testes.mjs               # 23 gate tests
node test/testes-adversariais.mjs  # 31 cases: 27 pass, 4 known gaps, 0 fail
node test/testes-hook.mjs          # 15 hook tests, including a real process over stdin and file config
```

or `npm test` for the three in sequence. The "LACUNA" (gap) cases in the adversarial suite are limitations recorded on purpose; the output says which one and why.

The worker test (`examples/operario-f2/teste-operario.sh`) opens real `claude -p` sessions: it spends your account quota and takes minutes. It does not run in `npm test` or in CI.

## Honest limits

- **This is not total security.** It is a set of locks tested on one version of one product, on one operating system, in non-interactive mode. Permission behavior changes between Claude Code versions.
- **Tested:** 1 version (2.1.311), 1 OS (Windows 11), 12 deny/path scenarios, 5 hook variants, 3 tool-inheritance scenarios, 10 worker cases, 69 Node tests.
- **Not tested:** Linux/macOS behavior of Claude Code, interactive mode, other versions, a hook blocking through JSON `deny`, an agent editing its own `settings.json`, broad `Grep` sweeps over a folder with a `Read` deny, `NotebookEdit`/`MultiEdit` one by one. Full list in `docs/FINDINGS.md`, section 6.
- **The gate decides by text.** Without `resolverReal` it cannot see symlinks, junctions or 8.3 names. The layer that touches the disk is the one that protects.
- **Level 2 needs a screen.** In `-p` there is no screen, so level 2 becomes a denial. That is intentional.
- **What the agent writes, the agent can undo.** Hook, gate, settings and log must stay outside the folder the agent writes to. For a read-only worker that is trivial; for one that writes, it is the first problem to solve.

## Glossary

| In the code | Meaning |
|---|---|
| `portão` / `criarPortao` | gate / create gate |
| `decidir`, `permitido`, `motivo` | decide, allowed, reason |
| `ferramenta`, `caminho`, `alvoGit` | tool, path, git target |
| `raizes`, `leitura`, `escrita` | roots, read, write |
| `nivel`, `limiteDia`, `confirmadoNaTela` | level, daily limit, confirmed on screen |
| `parar`, `retomar`, `auditoria` | stop, resume, audit trail |
| `operário`, `quintal`, `negado` | worker agent, sandbox folder ("backyard"), denied |
| `lacuna` | known gap |

## Contributing

Found a behavior that is not in `docs/FINDINGS.md`? Open an issue with version, OS and steps: that is exactly the kind of contribution this repository wants. See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md). If it is a security flaw in a third-party product, report it to the vendor first, through their security channel, and only then bring it here.

Changes are listed in [CHANGELOG.md](CHANGELOG.md).
