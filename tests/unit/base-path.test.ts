import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveProjectContext } from "../../src/project/context.js";
import { buildBasePathEnv, resolveBasePath } from "../../src/pages/base-path.js";

const tempDirs: string[] = [];

function makeWs(files: Record<string, string> = {}) {
  const ws = mkdtempSync(join(tmpdir(), "area44-pages-basepath-"));
  tempDirs.push(ws);
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(join(ws, name, ".."), { recursive: true });
    writeFileSync(join(ws, name), content, "utf8");
  }
  return resolveProjectContext({ workingDirectory: "." }, { GITHUB_WORKSPACE: ws });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("resolveBasePath", () => {
  it("resolves project site from GITHUB_REPOSITORY", () => {
    const ctx = makeWs();
    const res = resolveBasePath({ basePath: "auto", siteType: "auto" }, ctx, {
      GITHUB_REPOSITORY: "area44/my-docs",
    });
    expect(res.basePath).toBe("/my-docs/");
    expect(res.siteType).toBe("project");
    expect(buildBasePathEnv(res)).toEqual({
      PAGES_BASE_PATH: "/my-docs/",
      PAGES_SITE_TYPE: "project",
    });
  });

  it("resolves user/organization site for <owner>.github.io", () => {
    const ctx = makeWs();
    const res = resolveBasePath({ basePath: "auto", siteType: "auto" }, ctx, {
      GITHUB_REPOSITORY: "area44/area44.github.io",
    });
    expect(res.basePath).toBe("/");
    expect(res.siteType).toBe("user");
  });

  it("uses root path when CNAME custom domain exists", () => {
    const ctx = makeWs({ CNAME: "docs.area44.dev\n" });
    const res = resolveBasePath({ basePath: "auto", siteType: "auto" }, ctx, {
      GITHUB_REPOSITORY: "area44/docs",
    });
    expect(res.basePath).toBe("/");
    expect(res.source).toBe("custom-domain");
  });

  it("honors explicit base-path override and normalizes trailing slash", () => {
    const configContent = "export default { base: '/old/' };";
    const ctx = makeWs({ "vite.config.ts": configContent });
    const res = resolveBasePath({ basePath: "/custom", siteType: "auto" }, ctx, {
      GITHUB_REPOSITORY: "area44/docs",
    });
    expect(res.basePath).toBe("/custom/");
    expect(res.source).toBe("explicit");
    // Must never mutate user config files.
    expect(readFileSync(join(ctx.projectDir, "vite.config.ts"), "utf8")).toBe(configContent);
  });

  it("leaves base-path unresolved when GITHUB_REPOSITORY is missing", () => {
    const ctx = makeWs();
    const res = resolveBasePath({ basePath: "auto", siteType: "auto" }, ctx, {});
    expect(res.basePath).toBeNull();
    expect(res.source).toBe("unresolved");
    expect(buildBasePathEnv(res)).toEqual({});
  });
});
