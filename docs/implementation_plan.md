# Implementation Plan

Deliver in small PR-sized milestones. Update this plan as work lands; do not mark items complete without evidence.

## M0 — Repository foundation

- [x] Initialize repository, license, README, contributing and security docs.
- [x] Configure TypeScript, pnpm, Rolldown, Oxlint, Oxfmt and Vitest.
- [x] Add CI for typecheck, lint, format, tests and bundle.
- [x] Commit generated `dist/index.js`.

## M1 — Action contract and engine core

- [x] Define `action.yml` inputs/outputs.
- [x] Implement input parsing and validation.
- [x] Implement logger, typed errors and safe process runner.
- [x] Add unit tests.

## M2 — Project and package manager detection

- [x] Resolve `working-directory`.
- [x] Detect workspace root and lockfile location.
- [x] Parse `packageManager`.
- [x] Detect pnpm/npm/Yarn/Bun lockfiles.
- [x] Handle conflicts and ambiguity.
- [x] Implement immutable install commands and custom install command.

## M3 — Build resolution and adapters

- [x] Explicit build command.
- [x] package.json build script.
- [x] Framework adapter detection.
- [x] Vite and Astro adapters.
- [x] Angular adapter.
- [x] SvelteKit static adapter.
- [x] Nuxt static generation.
- [x] Next.js static export.
- [x] Plain static and custom build.
- [x] Unsupported SSR diagnostics.

## M4 — Output and base-path validation

- [x] Resolve output directory.
- [x] Validate existence, directory type and non-empty output.
- [x] Prevent path traversal and symlink escape.
- [x] Implement project/user base-path context.
- [x] Ensure no config mutation.

## M5 — Cache and security

- [x] Add package-manager cache.
- [x] Add lockfile-aware cache keys.
- [x] Add cache opt-out.
- [x] Pin workflow actions by SHA.
- [x] Add security/dependency checks.
- [x] Add hostile-path and secret-log tests.

## M6 — Integration and release

- [x] Add integration fixtures for supported frameworks.
- [x] Test monorepo layouts and package managers.
- [x] Verify generated bundle consistency.
- [x] Complete README and troubleshooting.
- [x] Add SemVer release workflow and GitHub Releases.
- [x] Maintain major tag `v1`.
- [ ] Run full CI on GitHub and publish v1.0.0.

## Required PR checklist

- [x] Scope matches build-only product.
- [x] Tests added/updated and actually run.
- [x] Docs updated.
- [x] Bundle regenerated and committed if required.
- [x] No deploy action, artifact upload, OIDC or Pages write permission added.
- [x] Security implications reviewed.
