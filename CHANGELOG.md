# Changelog

All notable changes to `area44/pages` are documented in this file.

## Unreleased (preparing 1.0.0)

### Added
- Build-only GitHub Composite Action (`action.yml`) with inputs for Node version, package manager, install/build commands, output directory, monorepo working directory, cache opt-out, site type, and base path.
- Zero-runtime-dependency TypeScript engine bundled into committed `dist/index.js` using Rolldown.
- Package manager detection (`packageManager` field first, then lockfiles) for pnpm, npm, Yarn (Classic v1 and Berry v2+), and Bun (`bun.lock` and legacy `bun.lockb`), failing on conflicts or ambiguity.
- Frozen/immutable default installs and shorthand install commands (`pnpm install`, `npm ci`, `yarn install`, `bun install`), plus explicit custom command support.
- Build resolution order: explicit `build-command`, `package.json` `scripts.build`, framework adapters (Vite, Astro, Angular, SvelteKit static, Nuxt static, Next.js static export), plain static directory, or fail clearly without retrying.
- SSR rejection diagnostics for unsupported Next.js, Astro, Angular, SvelteKit, and Nuxt server configurations.
- Output directory validation with boundary containment, empty/missing/root/`.git`/`node_modules` rejection, and broken/escaping symlink rejection.
- Non-mutating base-path context (`PAGES_BASE_PATH` and `PAGES_SITE_TYPE`) for project sites, user/organization sites, and custom `CNAME` domains.
- Lockfile-hashed automatic package-manager store caching with `cache: false` opt-out.
- Secret redaction in logs and child process output, plus safe GitHub Actions output/env heredoc serialization.
- Unit tests, hostile-path/security tests, and end-to-end integration tests executing `dist/index.js`.
- SHA-pinned CI, CodeQL, Dependency Review, Dependabot, and SemVer release workflows.
