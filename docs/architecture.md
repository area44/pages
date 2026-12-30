# Architecture

## High-level flow

```mermaid
flowchart TD
    CW[Caller workflow]
    CA[area44/pages Composite Action]
    D[Detect step]
    SN[Setup Node.js step]
    SB[Setup Bun step]
    SP[Setup pnpm step]
    CP[Resolve package-manager cache path step]
    CS[Cache package-manager store step]
    B[Build step]

    CW --> CA
    CA --> D
    D --> SN
    D --> SB
    D --> SP
    D --> CP
    D --> CS
    D --> B

    subgraph Detect
    D1[Parse and validate inputs]
    D2[Resolve project/monorepo context]
    D3[Detect runtime: Node.js 26+ or Bun 1.x]
    D4[Detect package manager: pnpm 12+, npm, yarn 2+, bun]
    D5[Resolve cache key outputs]
    D6[Emit detection outputs]
    end
    D --> D1
    D1 --> D2
    D2 --> D3
    D3 --> D4
    D4 --> D5
    D5 --> D6

    subgraph Build
    B1[Install dependencies frozen/immutable lockfile]
    B2[Build validated command, executed exactly once]
    B3[Validate output existence, directory, non-empty, containment]
    end
    B --> B1
    B1 --> B2
    B2 --> B3

    style CA fill:#f9f,stroke:#333,stroke-width:2px
    style B3 fill:#fff,stroke:#333,stroke-dasharray: 5 5
```

There is deliberately no deployment or artifact-upload stage.
```

## Source layout

```text
action.yml
src/
  index.ts              # Entry point: detect and build phases
  core/
    errors.ts           # Typed PagesError with code, stage, remediation
    inputs.ts           # Parse and validate action inputs
    logger.ts           # Actions-aware logger with secret redaction
    outputs.ts          # GITHUB_OUTPUT / GITHUB_ENV serialization
    env.ts              # PAGES_BASE / PAGES_URL validation and propagation
    process.ts          # Safe child process spawning (argument arrays, no shell)
    paths.ts            # Path containment and symlink safety
  detection/
    project.ts          # Resolve workspace root and project directory
    runtime.ts          # Runtime detection (.nvmrc, .node-version, .tool-versions, volta.node, engines.node)
    package-manager.ts  # Deterministic package manager detection (pnpm 12+, npm, yarn 2+, bun)
    workspace.ts        # Lockfile discovery, package.json reading
    framework.ts        # Framework adapter ordering and confidence ranking
  setup/
    runtime.ts          # Runtime setup plan resolution
    package-manager.ts  # Package manager setup plan resolution
  installation/
    dependencies.ts     # Install plan resolution (immutable lockfile)
  build/
    command.ts          # Build plan resolution and execution
  pages/
    output-validation.ts # Output directory validation
    cache.ts            # Cache key generation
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

- `index`: Orchestrates detect and build phases. Two entry points: `detect` phase and `build` phase.
- `core/inputs`: Parse action inputs, validate enums and defaults. Reject control characters.
- `core/env`: Read, validate, and propagate `PAGES_BASE` and `PAGES_URL`.
- `core/outputs`: Write `GITHUB_OUTPUT` and `GITHUB_ENV` with safe heredoc serialization.
- `core/logger`: Structured logging with GitHub Actions annotations and secret redaction.
- `core/process`: Spawn child processes with argument arrays; capture and redact output.
- `core/paths`: Path containment, symlink safety, null-byte rejection.
- `detection/project`: Resolve `working-directory` inside workspace; reject traversal and symlink escape.
- `detection/runtime`: Detect runtime and version from `.nvmrc`, `.node-version`, `.tool-versions`, `volta.node`, `engines.node`, explicit input, or default fallback.
- `detection/package-manager`: Deterministic detection (metadata → lockfile → explicit). Rejects conflicts and ambiguity. pnpm 12+, Yarn 2+, Bun 1.x enforced.
- `detection/workspace`: Read `package.json`, discover lockfiles, detect workspace markers.
- `detection/framework`: Identify candidate framework adapters by confidence.
- `setup/runtime`: Resolve which runtimes (Node.js, Bun) need setup based on detection result.
- `setup/package-manager`: Resolve which package managers need setup (pnpm, Bun, or none for npm/yarn).
- `installation/dependencies`: Resolve immutable install commands (frozen-lockfile / ci / immutable / custom).
- `build/command`: Resolve exactly one build strategy; execute it exactly once; fail on failure.
- `pages/output-validation`: Validate output directory existence, type, non-empty, boundary containment, symlink safety.
- `pages/cache`: Lockfile-hashed cache keys.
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
- No numbered phase headings.
