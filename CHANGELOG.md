# Changelog

All notable changes to `area44/pages` are documented in this file.

## Unreleased (preparing 1.0.0)

### Changed

- **Public interface:** Replaced `PAGES_BASE_PATH` and `PAGES_SITE_TYPE` with `PAGES_BASE` and `PAGES_URL` environment variables. Values must be explicitly set by the workflow; no automatic inference from repository metadata.
- **Inputs:** Removed `site-type` and `base-path` inputs. They are superseded by `PAGES_BASE` and `PAGES_URL`.
- **Outputs:** Removed `base-path` output.
- **Architecture:** Reorganized engine into a strict pipeline: Detect → Resolve Environment → Setup Runtime → Install → Build → Validate Output. Single invocation for build phase (detect phase for setup-time outputs).
- **Package manager:** pnpm 11+ only. Unsupported pnpm versions fail with `UNSUPPORTED_PNPM_VERSION`. Removed support for pnpm below 11.
- **Environment:** Removed base-path inference from `GITHUB_REPOSITORY` and `CNAME` detection. No framework configuration files are mutated.
- **CI:** Simplified workflows. Smoke tests now run against all supported package managers (pnpm, npm, Yarn, Bun, static). Release Please replaces manual release workflow.
- **Dependencies:** Renovate replaces Dependabot. Removed `.github/dependabot.yml`.

### Added

- `docs/ENVIRONMENT.md` — Documents `PAGES_BASE` and `PAGES_URL` with validation rules and examples.
- `docs/ARCHITECTURE.md` — Updated to reflect the refactored pipeline and module responsibilities.
- `docs/TECHNICAL_SPEC.md` — Updated to match the refactored implementation.
- `.release-please-manifest.json` — Release Please manifest for automated releases.
- `renovate.json` — Renovate configuration extending `github>area44/renovate-config`.
- Unit tests for `PAGES_BASE`/`PAGES_URL` environment validation.
- Integration tests for invalid `PAGES_BASE` and `PAGES_URL` values.

### Removed

- `src/pages/base-path.ts` — Base-path inference module removed (superseded by `PAGES_BASE`/`PAGES_URL`).
- `tests/unit/base-path.test.ts` — Replaced by `tests/unit/env.test.ts`.
- `.github/dependabot.yml` — Replaced by Renovate.
- `docs/api.md` — Superseded by README.md and docs/ENVIRONMENT.md.
- `docs/implementation_plan.md` — Internal plan superseded by implementation.

## 0.0.0

Initial release of `area44/pages` build-only composite action.
