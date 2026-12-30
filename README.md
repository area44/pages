# area44/pages

A **build-only** GitHub Composite Action that auto-detects runtime, package manager, and build configuration, installs dependencies, builds a static website, and validates the output. It does not deploy.

## Quick start

```yaml
name: GitHub Pages

on:
  push:
    branches: [main]
  pull_request:

permissions:
  contents: read

jobs:
  build:
    runs-on: ubuntu-latest

    steps:
      - name: Checkout
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1

      - name: Build website
        id: pages
        uses: area44/pages@v1
        env:
          PAGES_BASE: /repo/
          PAGES_URL: https://owner.github.io
```

Pin `area44/pages` (and all third-party actions) to a full commit SHA in security-sensitive workflows.

## Environment variables

| Variable | Required | Description | Example |
|---|---|---|---|
| `PAGES_BASE` | No | Deployment base path | `/repo/` |
| `PAGES_URL` | No | Deployment origin or domain | `https://owner.github.io` |

Both values are read from the workflow environment, validated, and propagated to the build process. They are **not** auto-generated or inferred. See [`docs/environment.md`](docs/environment.md) for details.

## Inputs

| Input | Default | Accepted values |
|---|---|---|
| `node-version` | `auto` | `auto`, or explicit Node.js version |
| `runtime` | `auto` | `auto`, `node`, `bun` |
| `package-manager` | `auto` | `auto`, `pnpm`, `npm`, `yarn`, `bun` |
| `install-command` | `auto` | `auto`, `pnpm install`, `npm ci`, `yarn install`, `bun install`, custom command |
| `build-command` | `auto` | `auto` or custom command |
| `output-dir` | `auto` | `auto` or explicit path validated against workspace boundaries |
| `working-directory` | `.` | Project directory relative to `GITHUB_WORKSPACE` |
| `cache` | `true` | `true`, `false` |

## Outputs

| Output | Description |
|---|---|
| `output-dir` | Resolved and validated static output directory |
| `package-manager` | Selected package manager |
| `node-version` | Actual Node.js version used |
| `runtime` | Detected runtime (`node` or `bun`) |
| `runtime-version` | Detected runtime version |

No deployment URL, artifact ID, or deployment status output.

## Supported environments

| Runtime | Minimum | Detection sources |
|---|---|---|
| Node.js | 26 | `.nvmrc`, `.node-version`, `.tool-versions`, `volta.node`, `engines.node`, input, default (`lts/*`) |
| Bun | 1.x | `.nvmrc`, `.node-version`, `.tool-versions`, `volta.node`, `engines.node`, input, default (`lts/*`) |

| Package manager | Minimum | Lockfile | Install command |
|---|---|---|---|
| pnpm | 12 | `pnpm-lock.yaml` | `pnpm install --frozen-lockfile` |
| npm | bundled | `package-lock.json` | `npm ci` |
| Yarn | 2+ (Berry) | `yarn.lock` | `yarn install --immutable` / `--frozen-lockfile` |
| Bun | 1.x | `bun.lock` | `bun install --frozen-lockfile` |

Detection priority: `packageManager` field → lockfile → explicit input. Conflicts fail closed.

## Links

- [Technical specification](docs/technical-spec.md)
- [Architecture](docs/architecture.md)
- [Environment variables](docs/environment.md)
- [Release Please config](release-please-config.json)

## Development

```bash
pnpm install --frozen-lockfile
pnpm run ci
```

Always rebuild and commit `dist/index.js` whenever `src/` changes.

## License

[MIT](LICENSE)
