# Technical Specification

**Status:** Approved project direction  
**Product:** Build-only GitHub Composite Action  
**Repository:** `area44/pages`

## 1. Product definition

`area44/pages` is a reusable GitHub Composite Action that installs project dependencies, detects or accepts a build command, builds a static website, and validates the output directory.

### Explicitly out of scope

- Deploying to GitHub Pages or any other host.
- Uploading Pages artifacts.
- `actions/deploy-pages` or `actions/upload-pages-artifact`.
- Deployment environments, OIDC, `pages: write`, `id-token: write`.
- Preview deployments.
- Returning a deployed website URL.

The project may understand Project Pages and User/Organization Pages base-path conventions, but it does not publish a site.

## 2. Goals

- Minimal consumer configuration: two environment variables (`PAGES_BASE`, `PAGES_URL`).
- Explicit overrides for non-standard projects.
- Support pnpm 11+, npm, Yarn, and Bun.
- Support monorepos via `working-directory`.
- Safe, deterministic dependency installation where lockfiles permit.
- Reliable output validation and actionable errors.
- Small and reviewable implementation with framework adapters.
- Strong security and CI from v1.

## 3. Non-goals

- Running SSR/server applications.
- Hosting backend services.
- Mutating framework configuration automatically.
- Guessing commands after a build failure.
- Managing DNS, custom domains, or GitHub Pages settings.
- Deploying or uploading build output.
- Automatic inference of environment values.

## 4. Public interface

### Environment variables

| Variable | Required | Description |
|---|---|---|
| `PAGES_BASE` | No | Deployment base path (e.g. `/repo/`). Validated as a URL path. |
| `PAGES_URL` | No | Deployment origin (e.g. `https://owner.github.io`). Validated as an HTTP(S) URL. |

No other environment variables are part of the public interface.

### Action inputs

| Input | Default | Accepted values |
|---|---|---|
| `node-version` | `lts/*` | Node version selector supported by setup tooling |
| `package-manager` | `auto` | `auto`, `pnpm`, `npm`, `yarn`, `bun` |
| `install-command` | `auto` | `auto`, `pnpm install`, `npm ci`, `yarn install`, `bun install`, custom command |
| `build-command` | `auto` | `auto` or custom command |
| `output-dir` | `auto` | `auto` or path subject to workspace boundary validation |
| `working-directory` | `.` | Project directory relative to workspace |
| `cache` | `true` | `true`, `false` |

### Action outputs

| Output | Description |
|---|---|
| `output-dir` | Resolved and validated output directory |
| `package-manager` | Package manager selected |
| `node-version` | Actual Node version |

No `page_url`, deployment ID, or artifact ID output.

## 5. Detection and execution

### 5.1 Execution pipeline

```text
Detect → Resolve Environment → Setup Runtime → Install → Build → Validate Output
```

Stages 1–2 run in the `detect` phase of the bundled engine. Stage 3 runs in Composite Action YAML steps. Stages 4–6 run in the `build` phase.

### 5.2 Project context

- Resolve `working-directory` against `GITHUB_WORKSPACE`.
- Reject missing directory, path traversal, and symlink escape outside workspace.
- Read package metadata from the selected project.
- For monorepos, locate workspace root and lockfile without changing the selected package working directory.

### 5.3 Package manager

Priority:

1. `packageManager` field in the relevant `package.json`/workspace root metadata.
2. Lockfile evidence.
3. Explicit user input.

Explicit input may resolve ambiguity. If metadata and lockfiles conflict, fail with a diagnostic unless the user explicitly overrides.

Recognized lockfiles:

- pnpm: `pnpm-lock.yaml`
- npm: `package-lock.json`
- Yarn: `yarn.lock`
- Bun: `bun.lock`, `bun.lockb`

Do not infer package manager solely from globally installed binaries.

### 5.4 pnpm version

Only pnpm 11 and newer is supported. Unsupported pnpm versions fail with `UNSUPPORTED_PNPM_VERSION` and a clear remediation message.

### 5.5 Install

- Use frozen/immutable lockfile behavior by default.
- Never update lockfiles automatically.
- pnpm: `pnpm install --frozen-lockfile`
- npm: `npm ci`
- Yarn Classic: `yarn install --frozen-lockfile`
- Yarn Berry: `yarn install --immutable`
- Bun: `bun install --frozen-lockfile`
- Custom install command takes precedence over automatic command selection.
- A failed install is a hard failure; no fallback package manager.

### 5.6 Build command

Resolution order:

1. Explicit `build-command`.
2. `scripts.build` in package.json.
3. Recognized framework adapter with a documented default.
4. Plain static project with no build step (only when output is unambiguous).
5. Otherwise fail with a clear instruction to set `build-command` and/or `output-dir`.

Do not retry a failed command using another strategy.

### 5.7 Framework support

| Framework | Requirements | Default build | Default output |
|---|---|---|---|
| Vite | `vite` dep + `vite.config.*` | `vite build` | `dist` (or literal `outDir`) |
| Astro | `astro` dep + `astro.config.*` | `astro build` | `dist` (or literal `outDir`) |
| Angular | `@angular/core` + `angular.json` | `ng build` | Parsed `outputPath` |
| SvelteKit | `@sveltejs/kit` + `@sveltejs/adapter-static` | `vite build` | `build` (or literal `pages`) |
| Nuxt | `nuxt` dep + `nuxt.config.*` | `nuxt generate` | `.output/public` |
| Next.js | `next` dep + `output: 'export'` | `next build` | `out` (or literal `distDir`) |
| Plain static | Single dir with `index.html` | none | detected dir |
| Custom | Explicit `build-command` or `scripts.build` | as configured | explicit or default |

SSR and server-dependent modes are unsupported.

## 6. Environment validation

### `PAGES_BASE`

- Must start with `/`.
- Must not contain `..`, `\`, or `://`.
- Normalized to end with `/` (except `/` itself).
- Error code: `INVALID_PAGES_BASE`.

### `PAGES_URL`

- Must be a parseable URL.
- Protocol must be `http:` or `https:`.
- Error code: `INVALID_PAGES_URL`.

Neither variable is auto-generated or inferred. Missing values are treated as unset (not an error).

## 7. Output validation

- Resolve output path relative to the project working directory.
- Require it to exist and be a directory.
- Require at least one publishable file.
- Reject repository root, `.git`, `node_modules`, and unsafe locations.
- Resolve symlinks and prevent escape outside the workspace boundary.
- `index.html` absence is a warning, not a failure.

## 8. Runtime and stack

- TypeScript engine bundled into committed `dist/index.js`.
- pnpm for this repository.
- Rolldown for bundling.
- Oxlint and Oxfmt.
- Vitest.
- Node selector defaults to `lts/*`.

## 9. Security

- Pin third-party workflow actions to full commit SHAs.
- Least-privilege permissions; no deployment permissions.
- No `eval`.
- Avoid unsafe shell interpolation.
- Validate all paths and symlinks.
- Never dump environment variables or secrets.
- Frozen installs.
- Secret redaction in logs and child process output.

## 10. Caching

- Enabled by default (`cache: true`).
- Key cache by package manager, lockfile hash, and Node.js major version.
- Cache package-manager store/cache directory.
- Allow `cache: false` opt-out.
- Cache must not affect correctness.

## 11. Release

- Release Please with Conventional Commits.
- `.release-please-manifest.json` manifest.
- Automated Release PR generation.
- GitHub Release generated when Release PR is merged.
- Version tags and `v1` major tag synchronization.
- Minimal GitHub permissions (`contents: write`, `pull-requests: write`).

## 12. Dependencies

- Renovate with `github>area44/renovate-config`.
- Dependabot removed.

## 13. CI

- TypeScript type checking.
- Oxlint.
- Oxfmt check.
- Vitest unit and integration tests.
- Build and bundle generation.
- Committed `dist/index.js` synchronization check.
- Scope and security checks.
- Composite Action smoke tests against fixtures.

## 14. Acceptance criteria

- One action invocation can build a conventional Vite project with sensible defaults.
- Build-only mode is the only mode.
- pnpm 11+, npm, Yarn, and Bun are supported.
- Static projects work without unnecessary runtime setup.
- Monorepo working directory is supported.
- Ambiguous/conflicting detection fails clearly.
- Output validation blocks unsafe paths.
- No deployment code, permissions, upload, or URL output exists.
- Only `PAGES_BASE` and `PAGES_URL` are public environment variables.
- Tests and docs cover supported and unsupported cases.
- `dist/index.js` is committed and synchronized.
