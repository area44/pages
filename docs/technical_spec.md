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

- Minimal consumer configuration.
- Explicit overrides for non-standard projects.
- Support pnpm, npm, Yarn and Bun.
- Support monorepos.
- Safe, deterministic dependency installation where lockfiles permit.
- Reliable output validation and actionable errors.
- Small and reviewable implementation with framework adapters.
- Strong security and CI from v1.

## 3. Non-goals

- Running SSR/server applications.
- Hosting backend services.
- Mutating framework config automatically.
- Guessing commands after a build failure.
- Managing DNS, custom domains or GitHub Pages settings.
- Deploying or uploading build output.

## 4. Proposed action inputs

| Input | Default | Description |
|---|---|---|
| `node-version` | `lts/*` | Node version used for the project build; allow exact versions |
| `package-manager` | `auto` | `auto`, `pnpm`, `npm`, `yarn`, `bun` |
| `install-command` | `auto` | `auto`, supported shorthand or custom command |
| `build-command` | `auto` | `auto` or custom command |
| `output-dir` | `auto` | Expected output directory |
| `working-directory` | `.` | Project directory, including monorepo package directory |
| `cache` | `true` | Enable/disable package-manager cache |
| `site-type` | `auto` | `auto`, `project`, `user`; used only for base-path context |
| `base-path` | `auto` | Explicit base path override |

Do not add deployment-related inputs.

### Install shorthand

- `pnpm install`: immutable/frozen pnpm install.
- `npm ci`: `npm ci`.
- `yarn install`: immutable install appropriate to the detected Yarn generation.
- `bun install`: frozen Bun install.

Custom commands must be treated as user-supplied shell commands and executed with clear documentation of the trust implications. Do not interpolate untrusted values into shell source.

## 5. Outputs

| Output | Description |
|---|---|
| `output-dir` | Resolved and validated output directory |
| `package-manager` | Package manager selected |
| `node-version` | Actual Node version |
| `base-path` | Resolved base path when reliable |

No `page_url`, deployment ID or artifact ID output.

## 6. Detection and execution

### 6.1 Project context

- Resolve `working-directory` against `GITHUB_WORKSPACE`.
- Reject missing directory and unsafe path resolution.
- Read package metadata from the selected project.
- For monorepos, locate workspace root and lockfile without changing the selected package working directory.
- Do not silently select among multiple candidate packages.

### 6.2 Package manager

Priority:

1. `packageManager` field in the relevant `package.json`/workspace root metadata.
2. Lockfile evidence.
3. Explicit user input.

Explicit input may resolve ambiguity. If metadata and lockfile contradict each other, fail with a diagnostic unless the user has explicitly overridden the detection and the override is documented as intentional.

Recognize:

- pnpm: `pnpm-lock.yaml`
- npm: `package-lock.json`
- Yarn: `yarn.lock`
- Bun: `bun.lock`

Do not infer package manager solely from globally installed binaries.

### 6.3 Install

- Use frozen/immutable lockfile behavior by default.
- Never update lockfiles automatically.
- Respect package-manager version metadata where practical.
- Cache package-manager download/store data, not arbitrary `node_modules` by default.
- Custom install command takes precedence over automatic command selection.
- A failed install is a hard failure; do not silently switch package managers.

### 6.4 Build command

Resolution order:

1. Explicit `build-command`.
2. `scripts.build` in package.json.
3. Recognized framework adapter with a documented default.
4. Static project with no build step only when a valid static source/output arrangement is explicitly identifiable.
5. Otherwise fail with a clear instruction to set `build-command` and/or `output-dir`.

Do not retry a failed command using another strategy.

### 6.5 Framework support

Initial adapter targets:

- Vite
- Astro
- Angular
- SvelteKit with static adapter
- Nuxt static generation
- Next.js static export
- Plain HTML/CSS/JavaScript
- Custom build

Support is conditional on producing static files. SSR and server-dependent modes are unsupported. Framework detection must not claim compatibility merely because a package is installed; inspect configuration or require explicit inputs where needed.

### 6.6 Output validation

- Resolve output path relative to the project working directory unless explicitly documented otherwise.
- Require it to exist and be a directory.
- Require at least one publishable file.
- Reject repository root, `.git`, and unsafe locations.
- Resolve symlinks and prevent escape outside the permitted project/workspace boundary.
- Do not delete or rewrite output.
- `index.html` absence may be a warning rather than universal failure, because some valid static outputs have non-root entry conventions.

## 7. Pages base-path context

The action is build-only but may help the build produce correct asset URLs.

- Project site commonly uses `/<repository>/`.
- User/organization site commonly uses `/`.
- A custom domain commonly uses `/`.
- Explicit `base-path` overrides detection.
- Do not silently edit Vite/Astro/Next/etc. configuration.
- Expose documented environment variables such as `PAGES_BASE_PATH` and `PAGES_SITE_TYPE` only when values can be resolved reliably.
- If reliable repository/site context is unavailable, require explicit input or leave the value unresolved rather than guessing.

## 8. Runtime and stack

- TypeScript engine bundled into committed `dist/index.js`.
- pnpm for this repository.
- Rolldown for bundling.
- Oxlint and Oxfmt.
- Vitest.
- Node selector defaults to `lts/*`, subject to support in the chosen setup tooling. Consumers may pin a specific Node version.
- Keep action-engine runtime requirements compatible with the selected GitHub-hosted runner and setup mechanism.

## 9. Security

- Pin third-party workflow actions to full commit SHAs.
- Least-privilege permissions; no deployment permissions.
- No `eval`.
- Avoid unsafe shell interpolation.
- Validate all paths and symlinks.
- Never dump environment variables or secrets.
- Frozen installs.
- Dependency review, Dependabot and CodeQL where applicable.
- Treat package scripts and build output as untrusted.
- Document that running a repository's package scripts executes project-controlled code.

## 10. Caching

- Enabled by default.
- Key cache by package manager, lockfile hash and relevant runtime version.
- Account for monorepo lockfile location.
- Cache package-manager store/cache.
- Allow `cache: false`.
- Cache must not affect correctness.

## 11. CI and release

CI:

- Typecheck
- Oxlint
- Oxfmt check
- Vitest unit tests
- Integration tests
- Bundle build
- Verify committed `dist/index.js` matches source
- Dependency/security checks

Release:

- SemVer tags.
- GitHub Release and changelog.
- Update major tag (`v1`) to latest compatible v1 release.
- Do not rewrite immutable version tags.
- Require CI success before release.

## 12. Acceptance criteria

- One action invocation can build a conventional Vite project with sensible defaults.
- Build-only mode is the only mode.
- All four package managers are supported.
- Monorepo working directory is supported.
- Ambiguous/conflicting detection fails clearly.
- Output validation blocks unsafe paths.
- No deployment code, permissions, upload or URL output exists.
- Tests and docs cover supported and unsupported cases.
- `dist/index.js` is committed and synchronized.
