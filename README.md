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
```

> **Version pinning.** The quick start above pins the `v1` major tag. For supply-chain security you can instead pin an exact commit SHA (for example `area44/pages@a11b050...`). Replace `v1` with the full 40-character SHA of the release you want to lock to; major tags are maintained on each new major release.

## Environment variables

| Variable     | Required | Description                 | Example                   |
| ------------ | -------- | --------------------------- | ------------------------- |
| `PAGES_BASE` | No       | Deployment base path        | `/repo/`                  |
| `PAGES_URL`  | No       | Deployment origin or domain | `https://owner.github.io` |

Both values are read from the workflow environment, validated, and propagated to the build process. They are **not** auto-generated or inferred. See [`docs/environment.md`](docs/environment.md) for details.

## Inputs

| Input               | Default | Accepted values                                                 |
| ------------------- | ------- | --------------------------------------------------------------- |
| `node-version`      | `auto`  | `auto`, or explicit Node.js version                             |
| `runtime`           | `auto`  | `auto`, `node`, `bun`                                           |
| `package-manager`   | `auto`  | `auto`, `pnpm`, `npm`, `bun`                                    |
| `install-command`   | `auto`  | `auto`, `pnpm install`, `npm ci`, `bun install`, custom command |
| `build-command`     | `auto`  | `auto` or custom command                                        |
| `output-dir`        | `auto`  | `auto` or explicit path validated against workspace boundaries  |
| `working-directory` | `.`     | Project directory relative to `GITHUB_WORKSPACE`                |
| `cache`             | `true`  | `true`, `false`                                                 |

## Outputs

| Output            | Description                                    |
| ----------------- | ---------------------------------------------- |
| `output-dir`      | Resolved and validated static output directory |
| `package-manager` | Selected package manager                       |
| `node-version`    | Actual Node.js version used                    |
| `runtime`         | Detected runtime (`node` or `bun`)             |
| `runtime-version` | Detected runtime version                       |

No deployment URL, artifact ID, or deployment status output.

## Development

```bash
pnpm install --frozen-lockfile
pnpm run ci
```

## License

[MIT](LICENSE)
