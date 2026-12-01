# Changelog

Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow [SemVer](https://semver.org/).

## [Unreleased]

### Fixed
- Gate: recognize `CONIN$`, `CONOUT$`, reserved names with spaces before the extension (e.g. `con .txt`), and superscript `COM¹`–`COM³`/`LPT¹`–`LPT³` device names (#2).

## [0.2.0] - 2026-12-01

### Added
- Hook: allowed roots can come from a JSON file through `PORTAO_HOOK_CONFIG` (see `examples/hook-config.exemplo.json`). A missing or invalid config is an internal error: exit code 2 in blocking mode. A whole drive (`C:/`) as a root is rejected.
- English `README.md` and `docs/FINDINGS.md`; the Portuguese originals are `README.pt-BR.md` and `docs/ACHADOS.md`.
- CI: `npm test` on Windows and Linux, Node 20 and 22.
- `SECURITY.md`, `CONTRIBUTING.md` and this changelog.

### Fixed
- Gate: a `resolverReal` that throws now denies (fail-closed) instead of propagating the exception. This was known gap 21.

### Changed
- Hook log lines carry `versao: "hook-0.2"`.
- Tests: 69 in total (23 gate, 31 adversarial with 4 known gaps, 15 hook).

## [0.1.0] - 2026-12-01

### Added
- The gate (`src/portao.mjs`), the `PreToolUse` hook (`src/hook-pretooluse.mjs`), 65 tests, the read-only worker recipe (`examples/operario-f2/`) and the test findings on Claude Code 2.1.311 (`docs/ACHADOS.md`). One finding (T8) is withheld until it is reported to the vendor.

[0.2.0]: https://github.com/adysonbruno/portao-agentes/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/adysonbruno/portao-agentes/releases/tag/v0.1.0
