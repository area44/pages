# Action API

## Usage

```yaml
- uses: actions/checkout@<FULL_COMMIT_SHA>

- name: Build website
  uses: area44/pages@v1
  with:
    node-version: lts/*
    package-manager: auto
    install-command: auto
    build-command: auto
    output-dir: auto
```

## Inputs

| Name | Default | Accepted values |
|---|---|---|
| `node-version` | `lts/*` | Node version selector supported by setup tooling |
| `package-manager` | `auto` | `auto`, `pnpm`, `npm`, `yarn`, `bun` |
| `install-command` | `auto` | `auto`, `pnpm install`, `npm ci`, `yarn install`, `bun install`, custom command |
| `build-command` | `auto` | `auto` or custom command |
| `output-dir` | `auto` | `auto` or relative/absolute path subject to validation |
| `working-directory` | `.` | Project directory relative to workspace or supported absolute path |
| `cache` | `true` | `true`, `false` |
| `site-type` | `auto` | `auto`, `project`, `user` |
| `base-path` | `auto` | `auto` or explicit path such as `/repo/` or `/` |

## Outputs

| Name | Description |
|---|---|
| `output-dir` | Validated output directory |
| `package-manager` | Selected package manager |
| `node-version` | Actual Node version |
| `base-path` | Resolved base path when known |

There is intentionally no deployment URL, artifact ID or deployment status output.

## Environment context

When reliably resolved, the engine may expose:

- `PAGES_BASE_PATH`
- `PAGES_SITE_TYPE`

These are build-time hints only. The action does not publish a website.

## Failure behavior

- Invalid input: fail before installation.
- Conflicting package-manager evidence: fail with explanation.
- Missing lockfile under immutable install: fail with remediation.
- Install failure: fail; no package-manager fallback.
- Build failure: fail; no alternative build retry.
- Missing/unsafe output: fail before success outputs are set.
- Unsupported SSR mode: fail with static-hosting limitation.
