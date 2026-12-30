# Architecture

## High-level flow

```text
Caller workflow
  └─ area44/pages Composite Action
       ├─ Phase 1: Detect
       │    ├─ Parse and validate inputs
       │    ├─ Resolve project/monorepo context
       │    ├─ Detect package manager (pnpm 11+, npm, yarn, bun, or none)
       │    ├─ Resolve build strategy (explicit command, script, adapter, static)
       │    ├─ Read and validate PAGES_BASE / PAGES_URL
       │    └─ Emit detection outputs (package-manager, version, should-cache, ...)
       ├─ Phase 2: Setup Runtime (Composite Action YAML steps)
       │    ├─ pnpm 11+  → pnpm/action-setup
       │    ├─ bun       → oven-sh/setup-bun
       │    ├─ npm/yarn  → actions/setup-node
       │    └─ static    → no runtime setup
       ├─ Phase 3: Cache path resolution (optional)
       ├─ Phase 4: Cache package-manager store (optional)
       ├─ Phase 5: Install dependencies (frozen/immutable lockfile)
       ├─ Phase 6: Build (validated command, executed exactly once)
       └─ Phase 7: Validate output (existence, directory, non-empty, containment)

There is deliberately no deployment or artifact-upload stage.

## Source layout

```text
action.yml
src/
  index.ts              # Entry point: Detect → Build pipeline
  core/
    errors.ts           # Typed PagesError with code, stage, remediation
    inputs.ts           # Parse and validate action inputs
    logger.ts           # Actions-aware logger with secret redaction
    outputs.ts          # GITHUB_OUTPUT / GITHUB_ENV serialization
    env.ts              # PAGES_BASE / PAGES_URL validation and propagation
    process.ts          # Safe child process spawning (argument arrays, no shell)
    paths.ts            # Path containment and symlink safety
  project/
    context.ts          # Resolve workspace root and project directory
    workspace.ts        # Lockfile discovery, package.json reading
  detection/
    package-manager.ts  # Deterministic package manager detection (pnpm 11+)
    framework.ts        # Framework adapter ordering and confidence ranking
    build.ts            # Build plan resolution and execution
  install/
    commands.ts         # Install plan resolution (immutable lockfile)
    installer.ts        # Install command execution
  pages/
    output-validation.ts # Output directory validation
    cache.ts            # Cache plan and store path resolution
  adapters/
    vite.ts, astro.ts, angular.ts, sveltekit.ts, nuxt.ts, next.ts,
    static.ts, custom.ts, types.ts
  types/
    index.ts            # Shared TypeScript types
dist/
  index.js              # Rolldown-bundled engine (committed)
tests/
  unit/                 # Unit tests for each module
  integration/          # Integration tests executing dist/index.js
  fixtures/             # Minimal deterministic fixture projects
```

## Module responsibilities

- `index`: Orchestrates the Detect → Build pipeline. Two entry points: `detect` phase and `build` phase.
- `core/inputs`: Parse action inputs, validate enums and defaults.
- `core/env`: Read, validate, and propagate `PAGES_BASE` and `PAGES_URL`.
- `core/outputs`: Write `GITHUB_OUTPUT` and `GITHUB_ENV` with safe heredoc serialization.
- `core/logger`: Structured logging with GitHub Actions annotations and secret redaction.
- `core/process`: Spawn child processes with argument arrays; capture and redact output.
- `core/paths`: Path containment, symlink safety, null-byte rejection.
- `project/context`: Resolve `working-directory` inside workspace; reject traversal and symlink escape.
- `project/workspace`: Read `package.json`, discover lockfiles, detect workspace markers.
- `detection/package-manager`: Deterministic detection (metadata → lockfile → explicit). Rejects conflicts and ambiguity. pnpm 11+ enforced.
- `detection/framework`: Identify candidate framework adapters by confidence.
- `detection/build`: Resolve exactly one build strategy; execute it exactly once; fail on failure.
- `install/commands`: Resolve immutable install commands (frozen-lockfile / ci / immutable).
- `install/installer`: Execute install plan; fail on non-zero exit.
- `pages/output-validation`: Validate output directory existence, type, non-empty, boundary containment, symlink safety.
- `pages/cache`: Lockfile-hashed cache keys; resolve package-manager store paths.
- `adapters`: Framework-specific build/output conventions. None mutate project config.

## Error model

Typed errors (`PagesError`) with:
- stable error code,
- stage,
- safe human-readable message,
- optional remediation,
- no secret-bearing command or environment dump.

## Important design constraints

- Detection returns data only; it never installs, modifies files, or executes project scripts.
- Build resolution produces exactly one selected strategy.
- Build failure is terminal; no retry with an alternative command.
- Adapters are independently testable and never mutate project config.
- No deploy/upload module exists.
- Public environment variables are limited to `PAGES_BASE` and `PAGES_URL`.
