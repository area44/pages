You are the lead engineer responsible for implementing the public GitHub repository `area44/pages`.

Read `AGENTS.md` and every document under `docs/` before making changes. Treat those files as the project requirements and source of truth. Inspect the repository state and existing code before planning modifications.

## Objective

Deliver a production-quality GitHub Composite Action that lets users build a static website and validates the resulting output directory. The user experience should be as close as possible to a single action invocation:

```yaml
- name: Build website
  uses: area44/pages@v1
  with:
    node-version: lts/*
    package-manager: auto
    install-command: auto
    build-command: auto
    output-dir: auto
```

**Strict scope boundary: BUILD ONLY.**
Do not implement or retain deployment functionality. Do not call `actions/upload-pages-artifact` or `actions/deploy-pages`. Do not create deployment jobs, environments, OIDC flows, Pages permissions, artifact publishing, or `page_url` outputs. The action must not deploy a website. It only builds and validates local output.

## Required product behavior

1. Provide a Composite Action with a stable, documented `action.yml` contract.
2. Bundle the TypeScript engine and required runtime dependencies into committed `dist/index.js`; consumers must not need to compile the action.
3. Support Node.js selection, defaulting to the latest supported LTS selector and allowing a pinned version.
4. Support pnpm, npm, Yarn, and Bun.
5. Detect package manager from `package.json` `packageManager` first, then lockfiles. Fail with a clear error when evidence conflicts or is ambiguous.
6. Support custom install/build commands and documented shorthand install commands.
7. Resolve build command in this order: explicit input, `package.json` `build` script, supported framework adapter. Never silently retry a failed build using another command.
8. Support monorepos via `working-directory`; detect workspace root/lockfile location safely.
9. Support static projects, Vite, Astro, Angular, SvelteKit static adapter, Nuxt static generation, and Next.js static export to the extent defined in the specification. Clearly reject or explain server-rendered targets that cannot be hosted as static output.
10. Validate output directory existence, type, non-emptiness and path safety before reporting success.
11. Support automatic dependency caching by package manager and lockfile, with a `cache` opt-out.
12. Be aware of GitHub Pages project-site versus user/organization-site base paths without mutating user config. Expose a resolved base path/environment contract only where reliable. This is build-context support, not deployment.
13. Provide meaningful outputs for resolved output directory, package manager, Node version and base path where available. No deployment URL output.
14. Ensure PR workflows can run build and validation without any deployment permissions.

## Engineering requirements

- TypeScript, pnpm, Rolldown, Oxlint, Oxfmt and Vitest.
- Unit tests for parsing, detection, command resolution, path validation and base-path logic.
- Integration fixtures for supported project types and monorepo layouts.
- Full CI: typecheck, lint, formatting check, tests, bundle build, bundle consistency check and security checks.
- Pin third-party actions by full commit SHA in project workflows.
- Least privilege, safe process execution, safe path handling, secret-safe logging, immutable installs and dependency review.
- Keep `dist/index.js` committed and synchronized.
- SemVer releases, GitHub Releases and a maintained major tag.

## Execution protocol

Work incrementally:
1. Inspect repository and report its current state.
2. Convert the specification into a concise implementation checklist.
3. Identify ambiguities or contradictions. If a decision is essential and cannot be resolved from the docs, ask one focused question; otherwise choose the safest option consistent with the spec and document it.
4. Implement in logical PR-sized milestones from `docs/implementation_plan.md`.
5. After each milestone, run relevant tests and report exact commands/results.
6. Before completion, run the full CI-equivalent suite and verify generated `dist/index.js`.
7. Review the final diff for scope creep, especially accidental deployment code or permissions.

Do not stop after producing only a plan if the repository is ready for implementation. Continue implementing the agreed milestones unless blocked by missing access, credentials, unavailable infrastructure, or a genuine unresolved product decision.

## Final report format

At the end, report:
- What was implemented.
- Important design decisions.
- Files changed.
- Tests and checks actually run, with pass/fail status.
- Known limitations and unsupported cases.
- Any follow-up issues.
- Explicit confirmation that no deployment functionality was implemented.

Do not claim completion for unimplemented milestones.
