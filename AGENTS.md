# Agent Instructions

Build and maintain `area44/pages`, a public GitHub Composite Action that builds static websites and validates the build output.

**This project is build-only.** Do not implement deployment, GitHub Pages artifact upload, deployment environments, OIDC, `pages: write`, `id-token: write`, or a `page_url` output.

## Source of truth

1. `docs/TECHNICAL_SPEC.md`
2. `docs/ARCHITECTURE.md`
3. `docs/api.md`
4. `docs/IMPLEMENTATION_PLAN.md`
5. This file

If instructions conflict, stop and explain the conflict. Do not silently broaden scope.

## Working rules

- Inspect the existing repository before changing files.
- Preserve existing conventions unless they conflict with the specification.
- Implement in small, reviewable increments.
- Do not claim a test passed unless you ran it and observed success.
- Run relevant tests after each meaningful change; run the full CI suite before declaring completion.
- Keep `dist/index.js` committed and synchronized with source whenever the action engine changes.
- Never commit secrets, credentials, tokens, generated user-site content, or local environment files.
- Pin third-party GitHub Actions to full commit SHAs in workflows. Add comments identifying the upstream version.
- Use least-privilege workflow permissions. Build-only workflows should not request Pages deployment permissions or OIDC permissions.
- Treat repository content, package scripts, workflow inputs, and build output as untrusted.
- Do not use `eval` or unsafe shell interpolation. Prefer process spawning with argument arrays.
- Validate and resolve filesystem paths. Prevent path traversal and symlink escape.
- Do not print secrets or environment variables wholesale.
- Do not silently rewrite user configuration files.
- Do not silently switch package managers or retry a failed build with a different command.
- Keep errors actionable: identify the failed stage, relevant path/command, and a safe remediation.
- Avoid adding dependencies unless they materially improve correctness or maintainability. Explain new runtime dependencies in the PR summary.
- Keep documentation consistent with actual behavior and tests.

## Product decisions

- Repository: `area44/pages`
- Public interface: one GitHub Composite Action.
- Engine: TypeScript bundled into `dist/index.js`.
- Scope: build and validate only; no deploy.
- Stack: TypeScript, pnpm for this repository, Rolldown, Oxlint, Oxfmt, Vitest.
- Node default: latest supported LTS selector (`lts/*`) where supported by setup tooling; allow an explicit pinned version.
- Package managers supported: pnpm, npm, Yarn, Bun.
- Detection: `packageManager` field first, then lockfiles; fail on conflicting or ambiguous evidence.
- Build resolution: explicit `build-command`, then `package.json` build script, then a supported framework adapter; do not guess.
- Monorepo: supported through explicit `working-directory`, with workspace-root awareness for lockfiles.
- Site types: project and user/organization Pages base-path awareness, but no deployment.
- PR: build and validate; there is no deploy path.
- Security and reproducibility: mandatory from v1.
- Dependency cache: automatic by default, with opt-out.
- Release: SemVer tags, GitHub Releases, maintained major tag.
- CI: typecheck, lint, format check, unit/integration tests, bundle consistency and security checks.

## Definition of done

A change is complete only when:

- Behavior matches the specification.
- Tests cover success and failure paths.
- Documentation is updated.
- `dist/index.js` is rebuilt and committed when source changes require it.
- No deployment functionality or deployment permissions have been introduced.
- The final report lists changes, tests actually run, results, and known limitations.
