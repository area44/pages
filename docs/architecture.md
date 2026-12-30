# Architecture

## High-level flow

```text
Caller workflow
  └─ area44/pages Composite Action
       ├─ setup Node
       ├─ invoke bundled TypeScript engine
       │    ├─ parse and validate inputs
       │    ├─ resolve project/monorepo context
       │    ├─ detect package manager
       │    ├─ install dependencies
       │    ├─ resolve build strategy
       │    ├─ run build
       │    ├─ resolve output directory
       │    └─ validate output and set outputs
       └─ finish
```

There is deliberately no deployment or artifact-upload stage.

## Suggested source layout

```text
action.yml
src/
  index.ts
  core/
    inputs.ts
    logger.ts
    errors.ts
    process.ts
    paths.ts
  project/
    context.ts
    workspace.ts
  detection/
    package-manager.ts
    framework.ts
    build.ts
  install/
    installer.ts
    commands.ts
  adapters/
    vite.ts
    astro.ts
    angular.ts
    sveltekit.ts
    nuxt.ts
    next.ts
    custom.ts
  pages/
    base-path.ts
    output-validation.ts
  types/
    index.ts
dist/
  index.js
tests/
  unit/
  integration/
  fixtures/
```

## Module responsibilities

- `inputs`: parse action inputs, validate enums and defaults.
- `context`: resolve workspace and project directory.
- `package-manager`: inspect package metadata and lockfiles; return a structured detection result or actionable error.
- `installer`: execute the selected package manager with safe arguments.
- `framework`: identify candidate adapter and confidence; avoid false-positive support.
- `build`: resolve one build command and execute it exactly once.
- `adapters`: framework-specific build/output conventions.
- `base-path`: calculate optional path context without editing project files.
- `output-validation`: validate output directory and path containment.
- `process`: run child processes, capture exit status and redact sensitive values.
- `index`: orchestrate the stages and publish action outputs.

## Error model

Use typed errors with:
- stable error code,
- stage,
- safe human-readable message,
- optional remediation,
- no secret-bearing command/environment dump.

## Important design constraints

- Detection should return data, not execute commands.
- Build resolution should produce exactly one selected strategy.
- Build failure is terminal.
- Adapters must be independently testable.
- No adapter may mutate project config.
- No deploy/upload module should exist.
