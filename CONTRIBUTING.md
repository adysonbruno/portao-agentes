# Contributing

Issues and pull requests are welcome in English or Portuguese.

## The most useful contribution: a finding

A behavior of an agent tool that is not in `docs/FINDINGS.md`, or that changed in a newer version. Open an issue with:

- product and exact version, operating system, execution mode (interactive or `-p`);
- the settings and the command line used;
- what you asked, what happened, and how you checked the target file afterwards;
- what you did **not** test.

Use an isolated folder and worthless files. Never paste real paths, secrets or logs from a real project. If the behavior is a security flaw in someone else's product, see [SECURITY.md](SECURITY.md) first.

## Code

- Node >= 20, zero dependencies. A pull request that adds a dependency needs a very good reason.
- Run `npm test` before opening the pull request. CI runs the same on Windows and Linux.
- A bug fix comes with a test. A new bypass goes into `test/testes-adversariais.mjs`.
- A limitation you cannot fix yet is recorded as a `LACUNA` (known gap) in that suite, with the reason, instead of being left out. The suite is not green at any cost.
- Fail-closed: when in doubt, the gate denies and the hook in blocking mode exits with 2.
- The audit trail and the hook log never store content or paths.
- Identifiers and comments in the code are in Portuguese; keep the style of the file you are editing.
- Add a line to `CHANGELOG.md`.

## What does not run in CI

`examples/operario-f2/teste-operario.sh` opens real agent sessions and spends account quota. Run it locally only if your change touches that example, and say so in the pull request.
