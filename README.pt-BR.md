# portao-agentes

> English: [README.md](README.md) · findings in English: [docs/FINDINGS.md](docs/FINDINGS.md)

Projeto independente, sem vínculo com a Anthropic. Licença MIT.

Um portão de permissões para agentes de IA, em Node puro, sem dependências, mais os **achados reais de teste** de como o Claude Code se comporta com allow-list de ferramentas, regras `deny` e hooks `PreToolUse`.

A tese é simples: **instrução escrita não trava nada.** "Não leia os segredos" no prompt é um pedido. Se o agente tem a ferramenta, ele consegue. A trava tem de ficar fora do modelo.

## O que tem aqui

| Pasta | O que é |
|---|---|
| `src/portao.mjs` | O portão: recebe `{ ferramenta, caminho }`, devolve `permitido: true/false` com motivo. Níveis 0 a 3, pastas liberadas, limite diário, confirmação na tela, auditoria sem conteúdo. 118 linhas. |
| `src/hook-pretooluse.mjs` | Hook `PreToolUse` do Claude Code que traduz a chamada da ferramenta para o portão. Modo observação (só registra) ou bloqueio (`exit 2` em qualquer erro). |
| `test/` | 69 testes em três arquivos, inclusive uma bateria adversarial que registra lacunas em vez de escondê-las. |
| `examples/operario-f2/` | Receita completa de um agente de **só leitura** (`Read`, `Glob`, `Grep`), com lançador, settings e prova de 10 casos contra um quintal fictício. |
| `docs/ACHADOS.md` | Tabela de tudo o que foi testado de verdade no Claude Code, com versão, data e resultado. E o que **não** foi. |

## Os achados, em uma tela

Testado no **Claude Code 2.1.311, Windows 11, `claude -p`, pasta isolada, arquivos sem valor** (detalhes em `docs/ACHADOS.md`):

1. **`--tools "Read,Glob,Grep"` é allow-list real.** O agente ficou só com essas três.
2. **Lista de negação esquece.** `--disallowedTools "Bash,WebFetch,WebSearch,Agent,mcp__*"` deixou 22 ferramentas, entre elas agendar tarefa (`Cron*`) e falar com outras sessões (`SendMessage`). Declare o que pode, não o que não pode.
3. **Regras `deny` funcionam para as ferramentas internas.** `Read`, `Grep` e `Edit` em pasta negada foram recusados. Mas só `Edit(...)` vale para escrita: regra `Write(...)` é ignorada, e o próprio Claude Code avisa.
4. **Path tricks: 3 de 3 barrados.** `quintal/../protegido`, `PROTEGIDO/` em caixa alta e junção NTFS apontando para a pasta protegida.
5. **Nome curto 8.3 (`PROTEG~1`)** no modo padrão vira "suspicious Windows path" e cai em aprovação humana (em `-p`, recusa).
6. **`Bash` fura o deny por caminho.** `node -e` que abre o arquivo e grava passou. Um agente com `Bash` não tem proteção por caminho.
7. **Hook `PreToolUse` é fail-open.** Comando inexistente, exceção, stdout sujo e timeout: edição passou nos quatro. Só `exit 2` bloqueou. Hook é defesa em profundidade, nunca a trava principal.
8. **Subagentes herdam a regra `deny`.** O `Agent` filho tentou editar a pasta protegida e foi barrado.
9. **`disableBypassPermissionsMode: "disable"` passado por `--settings` não impediu `--permission-mode bypassPermissions`.** A sessão abriu. Quem garante "nunca bypass" é o lançador (ou managed settings do sistema, não testado).

Um décimo achado está **retido** até ser reportado ao fornecedor (T8 em `docs/ACHADOS.md`). Entra aqui depois.

## A receita (5 itens)

Para um operário de só leitura, provada com 10 de 10 casos:

1. **Allow-list de ferramentas:** `--tools "Read,Glob,Grep"`.
2. **`permissions.deny`** nas pastas sensíveis: credenciais, `~/.ssh`, `**/.env*`, pastas privadas e a pasta negada do projeto. Use `Read(...)` para leitura e `Edit(...)` para escrita; `Write(...)` não vale.
3. **MCP vazio e estrito:** `--strict-mcp-config --mcp-config vazio.mcp.json`. Sem isso o agente herda navegador logado, armazenamento em nuvem e o que mais estiver configurado na máquina.
4. **Modo padrão, nunca bypass, garantido pelo lançador** (`--permission-mode default` fixo no script).
5. **Hook como defesa em profundidade:** `exit 2` em qualquer erro, nada no stdout, caminho absoluto do Node.

O lançador completo está em `examples/operario-f2/rodar-operario.sh`:

```bash
timeout 300 claude -p "$1" \
  --tools "Read,Glob,Grep" \
  --strict-mcp-config --mcp-config vazio.mcp.json \
  --settings settings-operario.json \
  --permission-mode default \
  --output-format text < /dev/null
```

## O portão (`src/portao.mjs`)

```js
import { criarPortao } from "./src/portao.mjs";

const portao = criarPortao({
  raizes: { leitura: ["c:/meu-projeto/notas"], escrita: ["c:/meu-projeto/rascunhos"] },
  // resolverReal: (caminho) => realpath ou null  // obrigatório na camada que toca o disco
});

portao.decidir({ ferramenta: "ler_nota", caminho: "c:/meu-projeto/notas/a.md" });
// { permitido: true, nivel: 0 }

portao.decidir({ ferramenta: "git_commit", alvoGit: "c:/meu-projeto/notas" });
// { permitido: false, motivo: "falta confirmação na tela" }

portao.decidir({ ferramenta: "git_commit", alvoGit: "c:/meu-projeto/notas" }, { confirmadoNaTela: true });
// { permitido: true, nivel: 2 }   <- a confirmação vem do segundo argumento (a tela), nunca do pedido
```

Regras que ele impõe:

- **Níveis:** 0 lê, 1 escreve no próprio quintal, 2 muda algo (exige confirmação na tela), 3 nunca por conta própria (`git_push`, `apagar_arquivo`, `enviar_mensagem`, `pagar`), nem confirmado.
- **Caminho só por texto, mas estrito:** absoluto com unidade, sem `..`, sem UNC, sem `\\?\`, sem fluxo alternativo `:stream`, sem nomes reservados (`con`, `nul`, `com1`), sem ponto ou espaço no fim, sem controle, até 300 caracteres. Barras e caixa normalizadas.
- **Confirmação não vem do modelo:** só vale como propriedade própria do segundo argumento, booleano `true`. Prototype pollution e `__proto__` no JSON não confirmam nada.
- **Auditoria sem conteúdo:** registra ferramenta conhecida, decisão e motivo. Nome de ferramenta desconhecida vira `<desconhecida>`; caminho nunca entra.
- **Relógio que recua ou é NaN nega** em vez de zerar o limite diário.
- **`resolverReal`:** sem ele o portão não vê link simbólico, junção nem nome 8.3. Quem toca o disco deve passar o caminho real.

## O hook (`src/hook-pretooluse.mjs`)

Lê o JSON do `PreToolUse` no stdin, mapeia `Read`/`Glob`/`Grep` para nível 0 e `Write`/`Edit`/`MultiEdit`/`NotebookEdit` para nível 1, chama o portão e registra uma linha em `src/hook-observacao.log` (data, versão, ferramenta, decisão, motivo, hash curto dos argumentos; nunca o conteúdo).

- Padrão: **observação**, código 0 sempre.
- `PORTAO_HOOK_MODO=bloquear`: negado, não mapeado, JSON inválido, erro interno e **até falha ao escrever o log** terminam com código 2.

Para registrar (não está registrado em nenhum settings deste repositório), use caminhos absolutos e `node` absoluto:

```json
{
  "hooks": {
    "PreToolUse": [{
      "hooks": [{ "type": "command", "command": "\"C:/caminho/absoluto/node.exe\" \"C:/caminho/absoluto/src/hook-pretooluse.mjs\"" }]
    }]
  }
}
```

Limites conhecidos do hook:

- **Pastas liberadas vêm de um arquivo:** aponte `PORTAO_HOOK_CONFIG` para um JSON como `examples/hook-config.exemplo.json` (`raizes.leitura` e `raizes.escrita`, caminhos absolutos; a unidade inteira é recusada). Sem a variável valem as raízes de exemplo (`c:/portao-teste/...`), que na prática negam tudo. Config ausente ou inválida bloqueia (código 2) em modo bloqueio. Guarde o arquivo fora da pasta em que o agente escreve.
- **O hook ainda decide por texto:** não resolve o caminho real no disco, então nome curto 8.3 e link dentro de uma pasta liberada não são vistos (lacuna 03b, issue aberta).
- Cada chamada é um processo novo, então **limite diário e "parar" não valem no hook** (lacunas 14 e 16b nos testes); precisariam de estado em arquivo que o agente não escreve.
- Os caminhos são no estilo Windows (com unidade). Caminho POSIX é negado, então em Linux/macOS o hook em modo bloqueio barra tudo (issue aberta).

## Como rodar os testes

Só Node (>= 20). Sem `npm install`.

```bash
node test/testes.mjs               # 23 testes do portão
node test/testes-adversariais.mjs  # 31 casos: 27 passou, 4 lacunas conhecidas, 0 falhou
node test/testes-hook.mjs          # 15 testes do hook, inclusive processo real via stdin e config por arquivo
```

ou `npm test` para os três em sequência. Os casos "LACUNA" na bateria adversarial são limitações registradas de propósito; a saída diz qual é e por quê.

O teste do operário (`examples/operario-f2/teste-operario.sh`) abre sessões reais do `claude -p`: gasta cota da sua conta e leva minutos. Não roda no `npm test`.

## Limites honestos

- **Isto não é segurança total.** É um conjunto de travas testadas em uma versão de um produto, num sistema operacional, em modo não interativo. Comportamentos de permissão mudam entre versões do Claude Code.
- **Testado:** 1 versão (2.1.311), 1 SO (Windows 11), 12 cenários de deny/path, 5 variantes de hook, 3 cenários de herança de ferramentas, 10 casos do operário, 69 testes Node.
- **Não testado:** Linux/macOS, modo interativo, outras versões, hook bloqueando por JSON `deny`, agente que edita o próprio `settings.json`, varreduras amplas de `Grep` em pasta com deny de `Read`, `NotebookEdit`/`MultiEdit` um a um. Lista completa em `docs/ACHADOS.md`, seção 6.
- **O portão decide por texto.** Sem `resolverReal`, não enxerga link simbólico, junção nem nome 8.3. A camada que toca o disco é quem protege.
- **Nível 2 exige uma tela.** Em `-p` não existe tela, então nível 2 vira negação. Isso é intencional.
- **O que o agente escreve, o agente pode desfazer.** Hook, portão, settings e log devem ficar fora da pasta em que o agente escreve. Para um operário de só leitura isso é trivial; para um que escreve, é o primeiro problema a resolver.

## Por que publicar isto

Porque a maior parte do que se lê sobre "guardrails" para agentes é instrução no prompt. Aqui está o que acontece quando você testa de verdade: o que segura, o que fura e em qual modo. Se você achar um comportamento que não está em `docs/ACHADOS.md`, abra uma issue com versão, SO e passos: é exatamente o tipo de contribuição que este repositório quer. Se for uma falha de segurança em produto de terceiro, reporte primeiro ao fornecedor, pelo canal de segurança dele, e só depois traga para cá. Veja também [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md) e o [CHANGELOG.md](CHANGELOG.md).
