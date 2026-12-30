# Contributing

Thank you for contributing to `area44/pages`.

## Scope rule

This repository is strictly **build-only**. Pull requests must not add deployment actions (`actions/upload-pages-artifact`, `actions/deploy-pages`), OIDC or Pages write permissions (`pages: write`, `id-token: write`), deployment environments, or `page_url` outputs.

## Local workflow

```bash
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm fmt:check
pnpm test
pnpm build
pnpm check:scope
```

If you modify anything under `src/`, run `pnpm build` and commit the updated `dist/index.js` in the same pull request. CI verifies that the committed bundle matches source via `pnpm verify:bundle`.

## PR checklist

- [ ] Scope matches build-only product.
- [ ] Unit and/or integration tests cover success and failure paths.
- [ ] Documentation matches actual behavior.
- [ ] `dist/index.js` is regenerated and committed when source changes require it.
- [ ] Third-party GitHub Actions are pinned to full 40-character commit SHAs.
- [ ] No deployment code, permissions, or URL outputs were introduced.
