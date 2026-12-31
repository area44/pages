import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveProjectContext } from "@/src/detection/project.js";
import {
  detectPackageManager,
  hasProjectDependencies,
  parsePackageManagerField,
} from "@/src/detection/package-manager.js";
import { PagesError } from "@/src/core/errors.js";

function expectPagesError(code: string, fn: () => void): void {
  try {
    fn();
    throw new Error("expected to throw");
  } catch (error) {
    expect(error).toBeInstanceOf(PagesError);
    expect((error as PagesError).code).toBe(code);
  }
}

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "area44-pages-pm-"));
  tempDirs.push(dir);
  return dir;
}

function writeJson(filePath: string, data: unknown): void {
  writeFileSync(filePath, JSON.stringify(data, null, 2), "utf8");
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("parsePackageManagerField", () => {
  it("parses valid values including sha hash suffix", () => {
    expect(parsePackageManagerField("pnpm@12.21.0")).toEqual({
      packageManager: "pnpm",
      version: "12.21.0",
      raw: "pnpm@12.21.0",
    });
    expect(parsePackageManagerField("bun@1.2.3")).toEqual({
      packageManager: "bun",
      version: "1.2.3",
      raw: "bun@1.2.3",
    });
  });

  it("rejects invalid or unsupported packageManager values", () => {
    expect(() => parsePackageManagerField("pnpm")).toThrowError(PagesError);
    expect(() => parsePackageManagerField("poetry@1.8.0")).toThrowError(PagesError);
    expect(() => parsePackageManagerField("yarn@4.5.0")).toThrowError(PagesError);
  });
});

describe("resolveProjectContext", () => {
  it("resolves monorepo working-directory within workspace", () => {
    const ws = makeTempDir();
    const appDir = join(ws, "apps", "web");
    mkdirSync(appDir, { recursive: true });
    writeJson(join(ws, "package.json"), {
      name: "root",
      packageManager: "pnpm@12.21.0",
      workspaces: ["apps/*"],
    });
    writeJson(join(appDir, "package.json"), { name: "web" });

    const ctx = resolveProjectContext({ workingDirectory: "apps/web" }, { GITHUB_WORKSPACE: ws });
    expect(ctx.isMonorepoPackage).toBe(true);
    expect(ctx.relativeWorkingDirectory).toBe("apps/web");
    expect(ctx.workspaceRootPackageJson?.packageManager).toBe("pnpm@12.21.0");
  });

  it("rejects traversal and symlink escape in working-directory", () => {
    const ws = makeTempDir();
    const outside = makeTempDir();
    symlinkSync(outside, join(ws, "escape-link"));

    expect(() =>
      resolveProjectContext({ workingDirectory: "../outside" }, { GITHUB_WORKSPACE: ws }),
    ).toThrowError(PagesError);
    expect(() =>
      resolveProjectContext({ workingDirectory: "escape-link" }, { GITHUB_WORKSPACE: ws }),
    ).toThrowError(PagesError);
  });
});

describe("detectPackageManager", () => {
  it("detects each supported lockfile", () => {
    const cases: Array<[string, string]> = [
      ["pnpm-lock.yaml", "pnpm"],
      ["package-lock.json", "npm"],
      ["bun.lock", "bun"],
    ];

    for (const [lockfile, expectedPm] of cases) {
      const ws = makeTempDir();
      writeJson(join(ws, "package.json"), { name: "site" });
      writeFileSync(join(ws, lockfile), "", "utf8");
      const ctx = resolveProjectContext({ workingDirectory: "." }, { GITHUB_WORKSPACE: ws });
      const result = detectPackageManager(ctx, "auto");
      expect(result.packageManager).toBe(expectedPm);
      expect(result.source).toBe("lockfile");
      expect(result.lockfileName).toBe(lockfile);
    }
  });

  it("detects monorepo root packageManager and lockfile from package working-directory", () => {
    const ws = makeTempDir();
    const appDir = join(ws, "apps", "docs");
    mkdirSync(appDir, { recursive: true });
    writeJson(join(ws, "package.json"), {
      name: "mono",
      packageManager: "pnpm@12.21.0",
      workspaces: ["apps/*"],
    });
    writeFileSync(join(ws, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n", "utf8");
    writeJson(join(appDir, "package.json"), { name: "docs" });

    const ctx = resolveProjectContext({ workingDirectory: "apps/docs" }, { GITHUB_WORKSPACE: ws });
    const result = detectPackageManager(ctx, "auto");
    expect(result.packageManager).toBe("pnpm");
    expect(result.version).toBe("12.21.0");
    expect(result.source).toBe("packageManager");
    expect(result.lockfilePath).toBe(join(ws, "pnpm-lock.yaml"));
  });

  it("does not conflict when devEngines.packageManager object equals the packageManager field", () => {
    const ws = makeTempDir();
    writeJson(join(ws, "package.json"), {
      name: "site",
      packageManager: "pnpm@12.21.0",
      devEngines: {
        packageManager: { name: "pnpm", version: "12.21.0" },
      },
    });
    writeFileSync(join(ws, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n", "utf8");

    const ctx = resolveProjectContext({ workingDirectory: "." }, { GITHUB_WORKSPACE: ws });
    const result = detectPackageManager(ctx, "auto");
    expect(result.packageManager).toBe("pnpm");
    expect(result.version).toBe("12.21.0");
  });

  it("does not conflict when devEngines.packageManager string equals the packageManager field", () => {
    const ws = makeTempDir();
    writeJson(join(ws, "package.json"), {
      name: "site",
      packageManager: "pnpm@12.21.0",
      devEngines: {
        packageManager: "pnpm@12.21.0",
      },
    });
    writeFileSync(join(ws, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n", "utf8");

    const ctx = resolveProjectContext({ workingDirectory: "." }, { GITHUB_WORKSPACE: ws });
    const result = detectPackageManager(ctx, "auto");
    expect(result.packageManager).toBe("pnpm");
  });

  it("conflicts when devEngines.packageManager object differs from the packageManager field", () => {
    const ws = makeTempDir();
    writeJson(join(ws, "package.json"), {
      name: "site",
      packageManager: "pnpm@12.21.0",
      devEngines: {
        packageManager: { name: "npm", version: "10.0.0" },
      },
    });
    writeFileSync(join(ws, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n", "utf8");

    const ctx = resolveProjectContext({ workingDirectory: "." }, { GITHUB_WORKSPACE: ws });
    expect(() => detectPackageManager(ctx, "auto")).toThrowError(
      /Conflicting packageManager evidence/,
    );
  });

  it("fails on conflict between packageManager field and lockfile", () => {
    const ws = makeTempDir();
    writeJson(join(ws, "package.json"), { name: "site", packageManager: "pnpm@12.0.0" });
    writeFileSync(join(ws, "package-lock.json"), "{}", "utf8");

    const ctx = resolveProjectContext({ workingDirectory: "." }, { GITHUB_WORKSPACE: ws });
    expect(() => detectPackageManager(ctx, "auto")).toThrowError(/Conflicting package manager/);
  });

  it("allows explicit override of conflict with a warning", () => {
    const ws = makeTempDir();
    writeJson(join(ws, "package.json"), { name: "site", packageManager: "pnpm@12.0.0" });
    writeFileSync(join(ws, "package-lock.json"), "{}", "utf8");

    const ctx = resolveProjectContext({ workingDirectory: "." }, { GITHUB_WORKSPACE: ws });
    const result = detectPackageManager(ctx, "npm");
    expect(result.packageManager).toBe("npm");
    expect(result.source).toBe("explicit-override");
    expect(result.warning).toContain("overrides detected evidence");
  });

  it("fails on ambiguous multiple lockfiles", () => {
    const ws = makeTempDir();
    writeJson(join(ws, "package.json"), { name: "site" });
    writeFileSync(join(ws, "pnpm-lock.yaml"), "", "utf8");
    writeFileSync(join(ws, "bun.lock"), "", "utf8");

    const ctx = resolveProjectContext({ workingDirectory: "." }, { GITHUB_WORKSPACE: ws });
    expect(() => detectPackageManager(ctx, "auto")).toThrowError(
      /Multiple package manager lockfiles/,
    );
  });

  it("fails when neither packageManager nor lockfile exists under auto", () => {
    const ws = makeTempDir();
    writeJson(join(ws, "package.json"), { name: "site" });

    const ctx = resolveProjectContext({ workingDirectory: "." }, { GITHUB_WORKSPACE: ws });
    expect(() => detectPackageManager(ctx, "auto")).toThrowError(
      /Could not detect package manager/,
    );
  });

  it("fails on unsupported pnpm versions below 12", () => {
    const ws = makeTempDir();
    writeJson(join(ws, "package.json"), { name: "site", packageManager: "pnpm@11.0.0" });
    writeFileSync(join(ws, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n", "utf8");

    const ctx = resolveProjectContext({ workingDirectory: "." }, { GITHUB_WORKSPACE: ws });
    expectPagesError("UNSUPPORTED_PNPM_VERSION", () => detectPackageManager(ctx, "auto"));
  });
});

describe("hasProjectDependencies", () => {
  it("returns false for package.json with only scripts", () => {
    const ws = makeTempDir();
    writeJson(join(ws, "package.json"), { name: "site", scripts: { build: "echo hi" } });
    const ctx = resolveProjectContext({ workingDirectory: "." }, { GITHUB_WORKSPACE: ws });
    expect(hasProjectDependencies(ctx)).toBe(false);
  });

  it("returns false for empty package.json", () => {
    const ws = makeTempDir();
    writeJson(join(ws, "package.json"), { name: "site" });
    const ctx = resolveProjectContext({ workingDirectory: "." }, { GITHUB_WORKSPACE: ws });
    expect(hasProjectDependencies(ctx)).toBe(false);
  });

  it("returns true when dependencies, devDependencies or peerDependencies exist", () => {
    const cases: Array<Record<string, unknown>> = [
      { dependencies: { foo: "1.0.0" } },
      { devDependencies: { foo: "1.0.0" } },
      { peerDependencies: { foo: "1.0.0" } },
      { dependencies: {}, devDependencies: { foo: "1.0.0" } },
    ];
    for (const pkg of cases) {
      const ws = makeTempDir();
      writeJson(join(ws, "package.json"), { name: "site", ...pkg });
      const ctx = resolveProjectContext({ workingDirectory: "." }, { GITHUB_WORKSPACE: ws });
      expect(hasProjectDependencies(ctx)).toBe(true);
    }
  });

  it("uses project's own package.json for monorepo packages (not scripts)", () => {
    const ws = makeTempDir();
    mkdirSync(join(ws, "app"), { recursive: true });
    writeJson(join(ws, "package.json"), { name: "root", dependencies: { foo: "1.0.0" } });
    writeJson(join(ws, "app", "package.json"), { name: "app", scripts: { build: "echo hi" } });
    const ctx = resolveProjectContext({ workingDirectory: "app" }, { GITHUB_WORKSPACE: ws });
    // hasProjectDependencies reads the project's own package.json; scripts alone don't count.
    expect(hasProjectDependencies(ctx)).toBe(false);
  });

  it("returns true when monorepo project's own package.json has dependencies", () => {
    const ws = makeTempDir();
    mkdirSync(join(ws, "app"), { recursive: true });
    writeJson(join(ws, "package.json"), { name: "root", scripts: { build: "echo hi" } });
    writeJson(join(ws, "app", "package.json"), { name: "app", dependencies: { foo: "1.0.0" } });
    const ctx = resolveProjectContext({ workingDirectory: "app" }, { GITHUB_WORKSPACE: ws });
    expect(hasProjectDependencies(ctx)).toBe(true);
  });
});
