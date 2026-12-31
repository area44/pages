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
    D4[Detect package manager: pnpm 12+, npm, bun]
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

````

## Source layout

```text
action.yml
src/
  index.ts
  core/
    errors.ts
    inputs.ts
    logger.ts
    outputs.ts
    env.ts
    process.ts
    paths.ts
  detection/
    project.ts
    runtime.ts
    package-manager.ts
    workspace.ts
    framework.ts
  setup/
    runtime.ts
    package-manager.ts
  installation/
    dependencies.ts
  build/
    command.ts
  pages/
    output-validation.ts
    cache.ts
  adapters/
    vite.ts, astro.ts, angular.ts, sveltekit.ts, nuxt.ts, next.ts,
    static.ts, custom.ts, types.ts
  types/
    index.ts
dist/
  index.js
tests/
  unit/
  integration/
  fixtures/
````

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
- `detection/package-manager`: Deterministic detection (metadata → lockfile → explicit). Rejects conflicts and ambiguity. pnpm 12+, Bun 1.x enforced.
- `detection/workspace`: Read `package.json`, discover lockfiles, detect workspace markers.
- `detection/framework`: Identify candidate framework adapters by confidence.
- `setup/runtime`: Resolve which runtimes (Node.js, Bun) need setup based on detection result.
- `setup/package-manager`: Resolve which package managers need setup (pnpm, Bun, or none for npm).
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
