# Security policy

## Supported versions

Only the latest release receives fixes.

## Reporting a problem in this repository

If you find a way to make the gate (`src/portao.mjs`) or the hook (`src/hook-pretooluse.mjs`) allow something they should deny, and it is **not** one of the known gaps listed in `docs/FINDINGS.md` section 5, please report it privately:

- Use **Security → Report a vulnerability** on this repository (GitHub private vulnerability reporting).
- Include the version, the operating system, the Node version and the smallest input that reproduces it.

This is a personal project maintained in spare time. Expect a first answer within a week. A fix comes with a test in `test/testes-adversariais.mjs` and a line in `CHANGELOG.md`.

Known gaps are public on purpose and are tracked as normal issues.

## Problems in third-party products

This repository documents how a third-party product behaved in tests. If you find a security flaw **in that product** (or any other), report it to its vendor first, through the vendor's own security channel, and only bring it here after it is fixed or the vendor agrees to disclosure. Do not open a public issue with an unreported bypass.

One finding of this repository (T8) is withheld for exactly this reason.

## Scope reminder

This is not a sandbox. The gate decides by text and the hook is defense in depth; see "Honest limits" in the README.
