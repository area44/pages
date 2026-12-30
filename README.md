# area44/pages

A **build-only** GitHub Composite Action that installs dependencies, builds a static website, and validates the resulting output directory.

> **Build-only scope:** `area44/pages` does **not** deploy websites, upload GitHub Pages artifacts, request `pages: write` or `id-token: write` permissions, configure OIDC/environments, or emit a `page_url` output.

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
        uses: actions/checkout@<FULL_COMMIT_SHA>

      - name: Build website
        id: pages
        uses: area44/pages@v1
        with:
          node-version: lts/*
          package-manager: auto
          install-command: auto
          build-command: auto
          output-dir: auto

      - name: Inspect outputs
        env:
          OUT_DIR: ${{ steps.pages.outputs.output-dir }}
          PM: ${{ steps.pages.outputs.package-manager }}
          NODE_VER: ${{ steps.pages.outputs.node-version }}
          BASE_PATH: ${{ steps.pages.outputs.base-path }}
        run: |
          echo "Built $OUT_DIR with $PM on Node $NODE_VER (base path: ${BASE_PATH:-unresolved})"
```

Pin `area44/pages` (and all third-party actions) to a full commit SHA in security-sensitive workflows.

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
| `site-type` | `auto` | `auto`, `project`, or `user` (build-time base-path context only). |
| `base-path` | `auto` | Explicit base path override (e.g. `/repo/` or `/`) or `auto`. Never edits user config files. |

## Outputs

| Output | Description |
|---|---|
| `output-dir` | Resolved and validated static output directory relative to `GITHUB_WORKSPACE`. |
| `package-manager` | Selected package manager (`pnpm`, `npm`, `yarn`, `bun`, or empty string for pure static sites without `package.json`). |
| `node-version` | Actual Node.js version used to run the build. |
| `base-path` | Resolved base path when reliably known (empty string otherwise). |

### Build-time environment variables

When reliably resolved, the engine passes and exports:

- `PAGES_BASE_PATH` (e.g. `/my-repo/` for project sites, `/` for user/org sites or custom `CNAME` domains)
- `PAGES_SITE_TYPE` (`project` or `user`)

These are **build-time hints only**. The action never rewrites framework configuration files.

## Supported package managers and install behavior

- **pnpm** (`pnpm-lock.yaml`): `pnpm install --frozen-lockfile`
- **npm** (`package-lock.json`): `npm ci`
- **Yarn** (`yarn.lock`): `yarn install --frozen-lockfile` (Classic v1) or `yarn install --immutable` (Berry v2+)
- **Bun** (`bun.lock`, legacy `bun.lockb`): `bun install --frozen-lockfile`

Detection priority:
1. `packageManager` field in `package.json` (project or workspace root)
2. Lockfiles in the project directory or ancestor workspace root
3. Explicit `package-manager` input (logs a warning when overriding conflicting evidence)

If metadata and lockfiles conflict or multiple lockfiles are present under `auto`, the action fails with an actionable error. It never silently switches package managers.

## Supported frameworks

| Framework | Detection | Default build | Default output | Notes |
|---|---|---|---|---|
| **Vite** | `vite` + `vite.config.*` (or `index.html`) | `vite build` | `dist` (or literal `build.outDir`) | Static output only. |
| **Astro** | `astro` + `astro.config.*` | `astro build` | `dist` (or literal `outDir`) | Fails clearly when `output: 'server'`. |
| **Angular** | `@angular/core` + `angular.json` | `ng build` | Parsed `outputPath` | Fails clearly on SSR / `outputMode: "server"` or ambiguous multi-app configs. |
| **SvelteKit** | `@sveltejs/kit` + `svelte.config.*` | `vite build` | `build` (or literal `pages`) | Requires `@sveltejs/adapter-static`; rejects server/auto adapters. |
| **Nuxt** | `nuxt` + `nuxt.config.*` | `nuxt generate` | `.output/public` | Rejects server Nitro presets (e.g. `node-server`). |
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
```

The action validates `working-directory` inside `GITHUB_WORKSPACE`, walks upward to the workspace root for `packageManager` and lockfiles, caches the package-manager store using the lockfile hash, and runs install/build inside `apps/web`.

## Security model

- **Untrusted code warning:** Running `install-command`, `scripts.build`, or custom `build-command` executes repository- and workflow-controlled code. Custom shell commands are passed to the shell directly and should be trusted/reviewed before running on pull requests.
- **No `eval` or shell interpolation:** Internal package-manager invocations use argument arrays (`shell: false`). All workflow inputs are passed via environment variables.
- **Path & symlink containment:** `working-directory` and `output-dir` are validated against `GITHUB_WORKSPACE`. Workspace root, `.git`, `node_modules`, path traversals (`..`), broken symlinks, and symlinks escaping the output boundary are rejected.
- **Secret redaction:** Known token formats and values from secret-named environment variables are redacted from action logs.
- **Immutable installs:** Default installs always use frozen/immutable lockfile flags.

## Troubleshooting

- **Conflicting package manager evidence:** Remove stale lockfiles, align `packageManager`, or pass an explicit `package-manager` input.
- **Missing lockfile under immutable install:** Commit the lockfile for your package manager, or pass a custom `install-command` explicitly.
- **Unsupported SSR mode:** Configure static output (`output: 'export'` for Next.js, `output: 'static'` for Astro, `@sveltejs/adapter-static` for SvelteKit, static preset for Nuxt, browser-only output for Angular).
- **Output directory is empty / missing:** Confirm the build writes files to `output-dir` or pass `output-dir` explicitly.

## Development

```bash
pnpm install --frozen-lockfile
pnpm run ci
```

Available scripts: `typecheck`, `lint`, `fmt`, `fmt:check`, `test`, `test:unit`, `test:integration`, `build`, `verify:bundle`, `check:scope`, `ci`.

Always rebuild and commit `dist/index.js` whenever `src/` changes.

## License

[MIT](LICENSE)
