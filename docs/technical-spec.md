# Technical Specification

**Status:** Approved project direction  
**Product:** Build-only GitHub Composite Action  
**Repository:** `area44/pages`

## 1. Product definition

`area44/pages` is a reusable GitHub Composite Action that auto-detects runtime, package manager, and build configuration, installs dependencies, builds a static website, and validates the output directory. It does not deploy.

### Explicitly out of scope

- Deploying to GitHub Pages or any other host.
- Uploading Pages artifacts.
- `actions/deploy-pages` or `actions/upload-pages-artifact`.
- Deployment environments, OIDC, `pages: write`, `id-token: write`.
- Preview deployments.
- Returning a deployed website URL.

The project may understand Project Pages and User/Organization Pages base-path conventions, but it does not publish a site.

## 2. Goals

- Zero-config default behavior: runtime and package manager auto-detected from repository files.
- Auto-detect Node.js from `.nvmrc`, `.node-version`, `.tool-versions`, `volta.node`, `engines.node`.
- Auto-detect package manager from `packageManager` field, lockfile, or workspace config.
- Fail-closed on conflicts: mismatched packageManager vs lockfile, multiple lockfiles, invalid runtime, missing lockfile, missing runtime.
- Independent Node.js and Bun runtime setup regardless of package manager.
- pnpm 12+, Yarn 2+ (Berry), Bun 1.x, npm supported.
- Explicit overrides for non-standard projects.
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
- Numbered phase headings in architecture documentation.

## 4. Public interface

### Environment variables

| Variable     | Required | Description                                                                      |
| ------------ | -------- | -------------------------------------------------------------------------------- |
| `PAGES_BASE` | No       | Deployment base path (e.g. `/repo/`). Validated as a URL path.                   |
| `PAGES_URL`  | No       | Deployment origin (e.g. `https://owner.github.io`). Validated as an HTTP(S) URL. |

No other environment variables are part of the public interface.

### Action inputs

| Input               | Default | Accepted values                                                                 |
| ------------------- | ------- | ------------------------------------------------------------------------------- |
| `node-version`      | `auto`  | `auto`, or explicit Node.js version selector                                    |
| `runtime`           | `auto`  | `auto`, `node`, `bun`                                                           |
| `package-manager`   | `auto`  | `auto`, `pnpm`, `npm`, `yarn`, `bun`                                            |
| `install-command`   | `auto`  | `auto`, `pnpm install`, `npm ci`, `yarn install`, `bun install`, custom command |
| `build-command`     | `auto`  | `auto` or custom command                                                        |
| `output-dir`        | `auto`  | `auto` or path subject to workspace boundary validation                         |
| `working-directory` | `.`     | Project directory relative to workspace                                         |
| `cache`             | `true`  | `true`, `false`                                                                 |

### Action outputs

| Output            | Description                             |
| ----------------- | --------------------------------------- |
| `output-dir`      | Resolved and validated output directory |
| `package-manager` | Package manager selected                |
| `node-version`    | Actual Node version                     |
| `runtime`         | Detected runtime (`node` or `bun`)      |
| `runtime-version` | Detected runtime version                |

No `page_url`, deployment ID, or artifact ID output.

## 5. Module structure

- `src/detection/project.ts` — project context and working-directory resolution
- `src/detection/runtime.ts` — runtime detection (`.nvmrc`, `.node-version`, `.tool-versions`, `volta.node`, `engines.node`)
- `src/detection/package-manager.ts` — package manager detection (pnpm 12+, Yarn 2+, Bun 1.x, npm)
- `src/detection/workspace.ts` — workspace and lockfile discovery
- `src/setup/runtime.ts` — runtime setup plan resolution
- `src/setup/package-manager.ts` — package manager setup plan resolution
- `src/installation/dependencies.ts` — install plan resolution
- `src/build/command.ts` — build plan resolution and execution
- `src/index.ts` — orchestrator with `detect` and `build` phases
- `action.yml` — composite action that only orchestrates steps

## 6. Detection and execution

### Runtime detection priority

1. `.nvmrc` in project directory
2. `.node-version` in project directory
3. `.tool-versions` (nodejs key) in project directory
4. `volta.node` in `package.json`
5. `engines.node` in `package.json` (exact version only)
6. Explicit `node-version` input
7. Default: `lts/*` (Node.js)

Accepted Node.js version selectors: `26`, `26.0`, `26.0.0` (optional `v` prefix), and LTS
selectors such as `lts/*`. Bun versions: `1`, `1.0.0`, etc.

Minimum: Node.js 26, Bun 1.x. LTS selectors are accepted as-is because no numeric major
floor can be applied to them.

### Package manager detection priority

1. `packageManager` field in relevant `package.json`/workspace root
2. Lockfile evidence
3. Explicit `package-manager` input

Recognized lockfiles:

- pnpm: `pnpm-lock.yaml`
- npm: `package-lock.json`
- Yarn: `yarn.lock`
- Bun: `bun.lock`

Minimum versions: pnpm 12+, Yarn 2+ (Berry), Bun 1.x.

### Fail-closed validation

- `packageManager` field vs lockfile mismatch → error unless explicitly overridden.
- Multiple lockfiles → error.
- Invalid runtime version → error.
- Workspace with multiple package managers → error.
- Missing lockfile under auto → error.
- Missing runtime version → error.

### Install

- Use frozen/immutable lockfile behavior by default.
- Never update lockfiles automatically.
- pnpm: `pnpm install --frozen-lockfile`
- npm: `npm ci`
- Yarn Classic: `yarn install --frozen-lockfile`
- Yarn Berry: `yarn install --immutable`
- Bun: `bun install --frozen-lockfile`
- Custom install command takes precedence over automatic command selection.
- A failed install is a hard failure; no fallback package manager.

### Build command

Resolution order:

1. Explicit `build-command`.
2. `scripts.build` in package.json.
3. Recognized framework adapter with a documented default.
4. Plain static project with no build step (only when output is unambiguous).
5. Otherwise fail with a clear instruction to set `build-command` and/or `output-dir`.

Do not retry a failed command using another strategy.

## 7. Environment validation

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

## 8. Output validation

- Resolve output path relative to the project working directory.
- Require it to exist and be a directory.
- Require at least one publishable file.
- Reject repository root, `.git`, `node_modules`, and unsafe locations.
- Resolve symlinks and prevent escape outside the workspace boundary.
- `index.html` absence is a warning, not a failure.

## 9. Runtime and stack

- TypeScript engine bundled into committed `dist/index.js`.
- pnpm for this repository.
- Rolldown for bundling.
- Oxlint and Oxfmt.
- Vitest.
- Node default: `lts/*` (CI uses Node 26).
- Strict `tsconfig.json`.

## 10. Security

- Pin third-party workflow actions to full commit SHAs.
- Least-privilege permissions; no deployment permissions.
- No `eval`.
- Avoid unsafe shell interpolation.
- Validate all paths and symlinks.
- Never dump environment variables or secrets.
- Frozen installs.
- Secret redaction in logs and child process output.

## 11. Caching

- Enabled by default (`cache: true`).
- Key cache by package manager, lockfile hash, and Node.js major version.
- Cache package-manager store/cache directory.
- Allow `cache: false` opt-out.
- Cache must not affect correctness.

## 12. Release

- Release Please with Conventional Commits.
- `release-please-config.json` config.
- `.release-please-manifest.json` manifest.
- Automated Release PR generation.
- GitHub Release generated when Release PR is merged.
- Version tags and `v1` major tag synchronization.
- Minimal GitHub permissions (`contents: write`, `pull-requests: write`).

## 13. Dependencies

- Renovate with `github>area44/renovate-config`.
- Dependabot removed.

## 14. CI

- Node 26, pnpm 12+, Bun 1.x, Yarn 2+ (Berry).
- TypeScript type checking.
- Oxlint.
- Oxfmt check.
- Vitest unit and integration tests.
- Build and bundle generation.
- Committed `dist/index.js` synchronization check.
- Scope and security checks.
- Composite Action smoke tests against fixtures (success and failure cases).
- Fail on smoke test failure.

## 15. Acceptance criteria

- One action invocation can build a conventional Vite project with sensible defaults.
- Build-only mode is the only mode.
- pnpm 12+, npm, Yarn 2+, Bun 1.x are supported.
- Static projects work without unnecessary runtime setup.
- Monorepo working directory is supported.
- Ambiguous/conflicting detection fails clearly.
- Output validation blocks unsafe paths.
- No deployment code, permissions, upload, or URL output exists.
- Only `PAGES_BASE` and `PAGES_URL` are public environment variables.
- Tests and docs cover supported and unsupported cases.
- `dist/index.js` is committed and synchronized.
