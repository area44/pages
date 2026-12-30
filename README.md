# area44/pages

A **build-only** GitHub Composite Action that installs dependencies, builds a static website, and validates the resulting output directory.

## Quick start

```yaml
name: Build static site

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

The action exposes two environment variables that must be explicitly set by the workflow:

| Variable | Required | Description | Example |
|---|---|---|---|
| `PAGES_BASE` | No | Deployment base path for the static site | `/repo/` |
| `PAGES_URL` | No | Deployment origin or domain | `https://owner.github.io` |

Both values are read from the workflow environment, validated, and propagated to the build process. They are **not** auto-generated or inferred from repository metadata. See [`docs/ENVIRONMENT.md`](docs/ENVIRONMENT.md) for details.

## Inputs

| Input | Default | Description |
|---|---|---|
| `node-version` | `lts/*` | Node.js version selector passed to `actions/setup-node` (allows pinned versions). |
| `package-manager` | `auto` | `auto`, `pnpm`, `npm`, `yarn`, or `bun`. |
| `install-command` | `auto` | `auto`, supported shorthand (`pnpm install`, `npm ci`, `yarn install`, `bun install`), or a custom shell command. |
| `build-command` | `auto` | `auto` or a custom shell command. |
| `output-dir` | `auto` | `auto` or an explicit directory path validated against workspace boundaries. |
| `working-directory` | `.` | Project directory relative to `GITHUB_WORKSPACE` (supports monorepo packages). |
| `cache` | `true` | Enable or disable automatic package-manager store caching (`true` / `false`). |

## Outputs

| Output | Description |
|---|---|
| `output-dir` | Resolved and validated static output directory relative to `GITHUB_WORKSPACE`. |
| `package-manager` | Selected package manager (`pnpm`, `npm`, `yarn`, `bun`, or empty string for pure static sites without `package.json`). |
| `node-version` | Actual Node.js version used to run the build. |

There is intentionally no deployment URL, artifact ID, or deployment status output.

## Supported package managers and install behavior

| Package manager | Lockfile | Install command |
|---|---|---|
| **pnpm** (11+) | `pnpm-lock.yaml` | `pnpm install --frozen-lockfile` |
| **npm** | `package-lock.json` | `npm ci` |
| **Yarn** (Classic v1 / Berry v2+) | `yarn.lock` | `yarn install --frozen-lockfile` / `yarn install --immutable` |
| **Bun** | `bun.lock`, `bun.lockb` | `bun install --frozen-lockfile` |
| **None** (static) | — | No install |

Detection priority:

1. `packageManager` field in `package.json` (project or workspace root)
2. Lockfile evidence in the project directory or workspace root
3. Explicit `package-manager` input (logs a warning when overriding conflicting evidence)

If metadata and lockfiles conflict or multiple lockfiles are present under `auto`, the action fails with an actionable error. It never silently switches package managers. Unsupported pnpm versions (below 11) fail clearly.

## Supported frameworks

| Framework | Detection | Default build | Default output | Notes |
|---|---|---|---|---|
| **Vite** | `vite` + `vite.config.*` | `vite build` | `dist` (or literal `build.outDir`) | Static output only. |
| **Astro** | `astro` + `astro.config.*` | `astro build` | `dist` (or literal `outDir`) | Fails clearly when `output: 'server'`. |
| **Angular** | `@angular/core` + `angular.json` | `ng build` | Parsed `outputPath` | Fails clearly on SSR / `outputMode: "server"`. |
| **SvelteKit** | `@sveltejs/kit` + `svelte.config.*` | `vite build` | `build` (or literal `pages`) | Requires `@sveltejs/adapter-static`; rejects server/auto adapters. |
| **Nuxt** | `nuxt` + `nuxt.config.*` | `nuxt generate` | `.output/public` | Rejects server Nitro presets. |
| **Next.js** | `next` + `next.config.*` | `next build` | `out` (or literal `distDir`) | Requires `output: 'export'`; rejects SSR and `standalone` mode. |
| **Plain static** | Single dir (`public`, `site`, `dist`, `build`, `out`, `docs`) with `index.html` | none | detected dir | Ambiguous multiple dirs require explicit `output-dir`. |
| **Custom** | Explicit `build-command` or `scripts.build` | as configured | explicit or adapter default | Never retried with another command on failure. |

Build resolution order:

1. Explicit `build-command`
2. `package.json` `scripts.build`
3. Supported framework adapter default
4. Unambiguous plain static directory (no build step)
5. Fail with remediation instructions

## Monorepos

Pass `working-directory` to target a package inside a workspace:

```yaml
- uses: area44/pages@v1
  with:
    working-directory: apps/web
  env:
    PAGES_BASE: /apps/web/
    PAGES_URL: https://owner.github.io
```

The action validates `working-directory` inside `GITHUB_WORKSPACE`, walks upward to the workspace root for `packageManager` and lockfiles, caches the package-manager store using the lockfile hash, and runs install/build inside the target directory.

## Security model

- **Untrusted code warning:** Running `install-command`, `scripts.build`, or custom `build-command` executes repository- and workflow-controlled code. Custom shell commands are passed to the shell directly and should be trusted/reviewed before running on pull requests.
- **No `eval` or shell interpolation:** Internal package-manager invocations use argument arrays (`shell: false`). All workflow inputs are passed via environment variables.
- **Path & symlink containment:** `working-directory` and `output-dir` are validated against `GITHUB_WORKSPACE`. Workspace root, `.git`, `node_modules`, path traversals (`..`), broken symlinks, and symlinks escaping the output boundary are rejected.
- **Secret redaction:** Known token formats and values from secret-named environment variables are redacted from action logs.
- **Immutable installs:** Default installs always use frozen/immutable lockfile flags.

## Troubleshooting

- **Conflicting package manager evidence:** Remove stale lockfiles, align `packageManager`, or pass an explicit `package-manager` input.
- **Missing lockfile under immutable install:** Commit the lockfile for your package manager, or pass a custom `install-command` explicitly.
- **Unsupported pnpm version:** area44/pages requires pnpm 11 or newer. Update your `packageManager` field or lockfile.
- **Unsupported SSR mode:** Configure static output (`output: 'export'` for Next.js, `output: 'static'` for Astro, `@sveltejs/adapter-static` for SvelteKit, static preset for Nuxt, browser-only output for Angular).
- **Output directory is empty / missing:** Confirm the build writes files to `output-dir` or pass `output-dir` explicitly.
- **Invalid PAGES_BASE or PAGES_URL:** Ensure `PAGES_BASE` is a URL path starting with `/` (e.g. `/`, `/repo/`) and `PAGES_URL` is a valid `http://` or `https://` URL.

## Development

```bash
pnpm install --frozen-lockfile
pnpm run ci
```

Available scripts: `typecheck`, `lint`, `fmt`, `fmt:check`, `test`, `test:unit`, `test:integration`, `build`, `verify:bundle`, `check:scope`, `ci`.

Always rebuild and commit `dist/index.js` whenever `src/` changes.

## Release

This project uses [Release Please](https://github.com/googleapis/release-please) for automated release management. Conventional Commits are required. Release PRs are generated automatically, and GitHub Releases are created when a Release PR is merged. The `v1` major tag is maintained.

## Dependency management

This project uses [Renovate](https://github.com/renovatebot/renovate) for dependency updates, extending the shared `area44/renovate-config`.

## License

[MIT](LICENSE)
