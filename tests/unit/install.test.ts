import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveProjectContext } from "../../src/detection/project.js";
import { detectPackageManager } from "../../src/detection/package-manager.js";
import { resolveInstallPlan } from "../../src/installation/dependencies.js";
import { PagesError } from "../../src/core/errors.js";

const tempDirs: string[] = [];

function makeProject(files: Record<string, string>) {
  const ws = mkdtempSync(join(tmpdir(), "area44-pages-install-"));
  tempDirs.push(ws);
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(ws, name), content, "utf8");
  }
  return resolveProjectContext({ workingDirectory: "." }, { GITHUB_WORKSPACE: ws });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("resolveInstallPlan", () => {
  it("uses immutable install arguments for each package manager", () => {
    const pnpmCtx = makeProject({ "package.json": "{}", "pnpm-lock.yaml": "" });
    expect(resolveInstallPlan(pnpmCtx, detectPackageManager(pnpmCtx, "auto"), "auto").args).toEqual(
      ["install", "--frozen-lockfile"],
    );

    const npmCtx = makeProject({ "package.json": "{}", "package-lock.json": "{}" });
    expect(resolveInstallPlan(npmCtx, detectPackageManager(npmCtx, "auto"), "auto").args).toEqual([
      "ci",
    ]);

    const yarnClassicCtx = makeProject({
      "package.json": "{}",
      "yarn.lock": "# yarn lockfile v1\n",
    });
    expect(
      resolveInstallPlan(yarnClassicCtx, detectPackageManager(yarnClassicCtx, "auto"), "auto").args,
    ).toEqual(["install", "--frozen-lockfile"]);

    const yarnBerryCtx = makeProject({
      "package.json": JSON.stringify({ packageManager: "yarn@4.5.0" }),
      "yarn.lock": "__metadata:\n  version: 8\n",
    });
    expect(
      resolveInstallPlan(yarnBerryCtx, detectPackageManager(yarnBerryCtx, "auto"), "auto").args,
    ).toEqual(["install", "--immutable"]);

    const bunCtx = makeProject({ "package.json": "{}", "bun.lock": "{}" });
    expect(resolveInstallPlan(bunCtx, detectPackageManager(bunCtx, "auto"), "auto").args).toEqual([
      "install",
      "--frozen-lockfile",
    ]);
  });

  it("supports matching shorthand install commands and rejects mismatches", () => {
    const ctx = makeProject({ "package.json": "{}", "pnpm-lock.yaml": "" });
    const pm = detectPackageManager(ctx, "auto");

    const plan = resolveInstallPlan(ctx, pm, "pnpm install");
    expect(plan.mode).toBe("shorthand");
    expect(plan.args).toEqual(["install", "--frozen-lockfile"]);

    expect(() => resolveInstallPlan(ctx, pm, "npm ci")).toThrowError(PagesError);
  });

  it("fails when lockfile is missing under immutable install", () => {
    const ctx = makeProject({ "package.json": JSON.stringify({ packageManager: "pnpm@12.0.0" }) });
    const pm = detectPackageManager(ctx, "auto");

    expect(() => resolveInstallPlan(ctx, pm, "auto")).toThrowError(/No lockfile found/);
    expect(() => resolveInstallPlan(ctx, pm, "pnpm install")).toThrowError(/requires a lockfile/);
  });

  it("allows custom install command even without a lockfile", () => {
    const ctx = makeProject({ "package.json": JSON.stringify({ packageManager: "npm@10.0.0" }) });
    const pm = detectPackageManager(ctx, "auto");

    const plan = resolveInstallPlan(ctx, pm, "npm install --no-audit");
    expect(plan.mode).toBe("custom");
    expect(plan.shellCommand).toBe("npm install --no-audit");
    expect(plan.usesImmutableFlag).toBe(false);
  });
});
