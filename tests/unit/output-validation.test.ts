import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveProjectContext } from "../../src/detection/project.js";
import { validateOutputDirectory } from "../../src/pages/output-validation.js";
import { PagesError } from "../../src/core/errors.js";

const tempDirs: string[] = [];

function makeDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "area44-pages-output-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("validateOutputDirectory", () => {
  it("accepts non-empty directory and reports index.html presence", () => {
    const ws = makeDir();
    mkdirSync(join(ws, "dist", "assets"), { recursive: true });
    writeFileSync(join(ws, "dist", "index.html"), "<h1>ok</h1>", "utf8");
    writeFileSync(join(ws, "dist", "assets", "app.js"), "console.log(1);", "utf8");

    const ctx = resolveProjectContext({ workingDirectory: "." }, { GITHUB_WORKSPACE: ws });
    const result = validateOutputDirectory(ctx, "dist");
    expect(result.fileCount).toBe(2);
    expect(result.hasIndexHtml).toBe(true);
    expect(result.warnings).toEqual([]);
    expect(result.relativeToWorkspace).toBe("dist");
  });

  it("warns rather than fails when index.html is absent", () => {
    const ws = makeDir();
    mkdirSync(join(ws, "dist"), { recursive: true });
    writeFileSync(join(ws, "dist", "404.html"), "not found", "utf8");

    const ctx = resolveProjectContext({ workingDirectory: "." }, { GITHUB_WORKSPACE: ws });
    const result = validateOutputDirectory(ctx, "dist");
    expect(result.hasIndexHtml).toBe(false);
    expect(result.warnings.length).toBe(1);
    expect(result.warnings[0]).toContain("index.html");
  });

  it("rejects missing, empty, or non-directory outputs", () => {
    const ws = makeDir();
    mkdirSync(join(ws, "empty"), { recursive: true });
    writeFileSync(join(ws, "file.html"), "<h1>file</h1>", "utf8");
    const ctx = resolveProjectContext({ workingDirectory: "." }, { GITHUB_WORKSPACE: ws });

    expect(() => validateOutputDirectory(ctx, "missing")).toThrowError(/does not exist/);
    expect(() => validateOutputDirectory(ctx, "empty")).toThrowError(/empty/);
    expect(() => validateOutputDirectory(ctx, "file.html")).toThrowError(/not a directory/);
  });

  it("rejects workspace root, .git, node_modules, and path traversal", () => {
    const ws = makeDir();
    mkdirSync(join(ws, ".git"), { recursive: true });
    writeFileSync(join(ws, ".git", "HEAD"), "ref: refs/heads/main\n", "utf8");
    mkdirSync(join(ws, "node_modules", "pkg"), { recursive: true });
    writeFileSync(join(ws, "node_modules", "pkg", "index.js"), "", "utf8");
    const ctx = resolveProjectContext({ workingDirectory: "." }, { GITHUB_WORKSPACE: ws });

    expect(() => validateOutputDirectory(ctx, ".")).toThrowError(PagesError);
    expect(() => validateOutputDirectory(ctx, ".git")).toThrowError(PagesError);
    expect(() => validateOutputDirectory(ctx, "node_modules")).toThrowError(PagesError);
    expect(() => validateOutputDirectory(ctx, "../../etc")).toThrowError(PagesError);
  });

  it("rejects symlinked output dir escape, escaping internal symlink, and broken symlink", () => {
    const ws = makeDir();
    const outside = makeDir();
    writeFileSync(join(outside, "secret.txt"), "top secret", "utf8");
    symlinkSync(outside, join(ws, "dist-escape"));

    mkdirSync(join(ws, "dist-inner-escape"), { recursive: true });
    symlinkSync(join(outside, "secret.txt"), join(ws, "dist-inner-escape", "leak.txt"));

    mkdirSync(join(ws, "dist-broken"), { recursive: true });
    symlinkSync(join(ws, "nonexistent.txt"), join(ws, "dist-broken", "dangling.txt"));

    const ctx = resolveProjectContext({ workingDirectory: "." }, { GITHUB_WORKSPACE: ws });

    expect(() => validateOutputDirectory(ctx, "dist-escape")).toThrowError(/symlink/);
    expect(() => validateOutputDirectory(ctx, "dist-inner-escape")).toThrowError(/symlink/);
    expect(() => validateOutputDirectory(ctx, "dist-broken")).toThrowError(/broken symlink/);
  });
});
