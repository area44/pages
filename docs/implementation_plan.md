# Implementation Plan

Deliver in small PR-sized milestones. Update this plan as work lands; do not mark items complete without evidence.

## M0 — Repository foundation

- [ ] Initialize repository, license, README, contributing and security docs.
- [ ] Configure TypeScript, pnpm, Rolldown, Oxlint, Oxfmt and Vitest.
- [ ] Add CI for typecheck, lint, format, tests and bundle.
- [ ] Commit generated `dist/index.js`.

## M1 — Action contract and engine core

- [ ] Define `action.yml` inputs/outputs.
- [ ] Implement input parsing and validation.
- [ ] Implement logger, typed errors and safe process runner.
- [ ] Add unit tests.

## M2 — Project and package manager detection

- [ ] Resolve `working-directory`.
- [ ] Detect workspace root and lockfile location.
- [ ] Parse `packageManager`.
- [ ] Detect pnpm/npm/Yarn/Bun lockfiles.
- [ ] Handle conflicts and ambiguity.
- [ ] Implement immutable install commands and custom install command.

## M3 — Build resolution and adapters

- [ ] Explicit build command.
- [ ] package.json build script.
- [ ] Framework adapter detection.
- [ ] Vite and Astro adapters.
- [ ] Angular adapter.
- [ ] SvelteKit static adapter.
- [ ] Nuxt static generation.
- [ ] Next.js static export.
- [ ] Plain static and custom build.
- [ ] Unsupported SSR diagnostics.

## M4 — Output and base-path validation

- [ ] Resolve output directory.
- [ ] Validate existence, directory type and non-empty output.
- [ ] Prevent path traversal and symlink escape.
- [ ] Implement project/user base-path context.
- [ ] Ensure no config mutation.

## M5 — Cache and security

- [ ] Add package-manager cache.
- [ ] Add lockfile-aware cache keys.
- [ ] Add cache opt-out.
- [ ] Pin workflow actions by SHA.
- [ ] Add security/dependency checks.
- [ ] Add hostile-path and secret-log tests.

## M6 — Integration and release

- [ ] Add integration fixtures for supported frameworks.
- [ ] Test monorepo layouts and package managers.
- [ ] Verify generated bundle consistency.
- [ ] Complete README and troubleshooting.
- [ ] Add SemVer release workflow and GitHub Releases.
- [ ] Maintain major tag `v1`.
- [ ] Run full CI and publish v1.0.0.

## Required PR checklist

- [ ] Scope matches build-only product.
- [ ] Tests added/updated and actually run.
- [ ] Docs updated.
- [ ] Bundle regenerated and committed if required.
- [ ] No deploy action, artifact upload, OIDC or Pages write permission added.
- [ ] Security implications reviewed.
