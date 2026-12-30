# Environment Variables

`area44/pages` exposes exactly two environment variables. Both are optional and must be explicitly set by the workflow. The action never auto-generates, infers, or substitutes defaults for these values.

## `PAGES_BASE`

**Purpose:** Defines the deployment base path used by the build process when configuring the generated static site.

**Format:** A URL path prefix starting with `/`. Must not contain `..`, backslashes, or a URL scheme. Normalized to always end with `/` (except `/` itself).

**Examples:**

| Value      | Normalized  | Notes                                   |
| ---------- | ----------- | --------------------------------------- |
| `/`        | `/`         | User/organization site or custom domain |
| `/repo/`   | `/repo/`    | Project site                            |
| `/my-repo` | `/my-repo/` | Trailing slash added automatically      |

**Validation:** Rejected if it does not start with `/`, or if it contains `..`, `\`, or `://`.

## `PAGES_URL`

**Purpose:** Defines the deployment origin or domain used by the build process when configuring the generated static site.

**Format:** A valid absolute URL with `http://` or `https://` protocol.

**Examples:**

| Value                           | Notes                       |
| ------------------------------- | --------------------------- |
| `https://owner.github.io`       | User/organization site      |
| `https://owner.github.io/repo/` | Project site with base path |

**Validation:** Rejected if it is not a parseable URL or if the protocol is not `http:` or `https:`.

## Propagation

When set, both variables are validated and exported to the build process via the GitHub Actions `GITHUB_ENV` file, making them available as `process.env.PAGES_BASE` and `process.env.PAGES_URL` during the build command.

## What is NOT done

- No automatic inference from `GITHUB_REPOSITORY` or other GitHub metadata.
- No default values are substituted when variables are unset.
- No framework configuration files are mutated (e.g. Vite `base`, Astro `site`, Next.js `basePath`).
- No additional framework-specific environment variables are introduced.
