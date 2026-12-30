# Security Policy

## Reporting a vulnerability

Please report suspected security vulnerabilities privately using GitHub Security Advisories for `area44/pages` rather than opening a public issue.

## Security guarantees and trust boundaries

- **Least privilege:** Consumer workflows only need `contents: read`. This action never requires `pages: write`, `id-token: write`, or deployment environment access.
- **Repository code execution:** Installing dependencies and running build scripts execute code controlled by the target repository. Review pull requests from untrusted forks before running privileged workflows or supplying secrets.
- **Path and symlink safety:** `working-directory` and `output-dir` are constrained to `GITHUB_WORKSPACE`; `.git`, `node_modules`, repository root, traversal paths, broken symlinks, and escaping symlinks are rejected.
- **No dynamic code execution:** The engine forbids `eval` and `new Function`, and passes inputs via environment variables rather than shell interpolation.
- **Pinned workflows:** Project workflows pin third-party actions to full commit SHAs.
