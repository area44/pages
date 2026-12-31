import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveProjectContext } from "@/src/detection/project.js";
import { detectRuntime } from "@/src/detection/runtime.js";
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
  const dir = mkdtempSync(join(tmpdir(), "area44-pages-runtime-"));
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

function makeContext(
  ws: string,
  projectPkg: unknown = null,
  rootPkg: unknown = null,
): ReturnType<typeof resolveProjectContext> {
  if (rootPkg !== null) {
    writeJson(join(ws, "package.json"), rootPkg);
  }
  const projectDir = projectPkg !== null ? join(ws, "app") : ws;
  if (projectPkg !== null) {
    mkdirSync(projectDir, { recursive: true });
    writeJson(join(projectDir, "package.json"), projectPkg);
  }
  return resolveProjectContext(
    { workingDirectory: projectPkg !== null ? "app" : "." },
    {
      GITHUB_WORKSPACE: ws,
    },
  );
}

function writeVersionFile(ws: string, fileName: string, content: string): void {
  writeFileSync(join(ws, fileName), content, "utf8");
}

describe("detectRuntime", () => {
  it("falls back to Node.js lts/* when no runtime evidence exists", () => {
    const ws = makeTempDir();
    writeJson(join(ws, "package.json"), { name: "site" });
    const ctx = makeContext(ws, null, { name: "site" });
    expect(detectRuntime(ctx)).toEqual({
      runtime: "node",
      version: "lts/*",
      source: "default",
      configFile: null,
    });
  });

  it.each(["26", "26.0", "26.0.0", "v26.15.1"])(
    "accepts .nvmrc with Node.js selector %s",
    (selector) => {
      const ws = makeTempDir();
      writeVersionFile(ws, ".nvmrc", selector);
      const ctx = makeContext(ws, null, { name: "site" });
      const result = detectRuntime(ctx);
      expect(result.runtime).toBe("node");
      expect(result.version).toBe(selector);
      expect(result.source).toBe("nvmrc");
      expect(result.configFile).toBe(".nvmrc");
    },
  );

  it("accepts .nvmrc with lts/* selector", () => {
    const ws = makeTempDir();
    writeVersionFile(ws, ".nvmrc", "lts/*");
    const ctx = makeContext(ws, null, { name: "site" });
    const result = detectRuntime(ctx);
    expect(result).toEqual({
      runtime: "node",
      version: "lts/*",
      source: "nvmrc",
      configFile: ".nvmrc",
    });
  });

  it("rejects .nvmrc with non-version content", () => {
    const ws = makeTempDir();
    writeVersionFile(ws, ".nvmrc", "not-a-version");
    const ctx = makeContext(ws, null, { name: "site" });
    expectPagesError("INVALID_NODE_VERSION", () => detectRuntime(ctx));
  });

  it("accepts .node-version with Node.js selector 26.0", () => {
    const ws = makeTempDir();
    writeVersionFile(ws, ".node-version", "26.0");
    const ctx = makeContext(ws, null, { name: "site" });
    const result = detectRuntime(ctx);
    expect(result.version).toBe("26.0");
    expect(result.source).toBe("node-version");
    expect(result.configFile).toBe(".node-version");
  });

  it("accepts .tool-versions with nodejs lts/*", () => {
    const ws = makeTempDir();
    writeVersionFile(ws, ".tool-versions", "nodejs lts/*\n");
    const ctx = makeContext(ws, null, { name: "site" });
    const result = detectRuntime(ctx);
    expect(result.version).toBe("lts/*");
    expect(result.source).toBe("tool-versions");
  });

  it("accepts volta.node 26.0.0", () => {
    const ws = makeTempDir();
    const ctx = makeContext(ws, null, { name: "site", volta: { node: "26.0.0" } });
    const result = detectRuntime(ctx);
    expect(result.version).toBe("26.0.0");
    expect(result.source).toBe("volta");
  });

  it.each(["26", "26.0", "26.0.0"])("accepts engines.node %s", (selector) => {
    const ws = makeTempDir();
    const ctx = makeContext(ws, null, { name: "site", engines: { node: selector } });
    const result = detectRuntime(ctx);
    expect(result.version).toBe(selector);
    expect(result.source).toBe("engines");
  });

  it("accepts engines.node exact version", () => {
    const ws = makeTempDir();
    const ctx = makeContext(ws, null, { name: "site", engines: { node: "26" } });
    const result = detectRuntime(ctx);
    expect(result.version).toBe("26");
    expect(result.source).toBe("engines");
  });

  it("falls back to default when engines.node is a semver range", () => {
    const ws = makeTempDir();
    const ctx = makeContext(ws, null, { name: "site", engines: { node: ">=26" } });
    const result = detectRuntime(ctx);
    expect(result.version).toBe("lts/*");
    expect(result.source).toBe("default");
  });

  it("reads and validates devEngines.runtime object with name and version", () => {
    const ws = makeTempDir();
    const ctx = makeContext(ws, null, {
      name: "site",
      devEngines: { runtime: { name: "node", version: "26.1.0" } },
    });
    const result = detectRuntime(ctx);
    expect(result).toEqual({
      runtime: "node",
      version: "26.1.0",
      source: "devEngines",
      configFile: "package.json (devEngines.runtime)",
    });
  });

  it("accepts devEngines.runtime node with lts/* version", () => {
    const ws = makeTempDir();
    const ctx = makeContext(ws, null, {
      name: "site",
      devEngines: { runtime: { name: "node", version: "lts/*" } },
    });
    const result = detectRuntime(ctx);
    expect(result.version).toBe("lts/*");
    expect(result.source).toBe("devEngines");
  });

  it("detects bun from devEngines.runtime string without version", () => {
    const ws = makeTempDir();
    const ctx = makeContext(ws, null, { name: "site", devEngines: { runtime: "bun" } });
    expect(detectRuntime(ctx)).toEqual({
      runtime: "bun",
      version: null,
      source: "devEngines",
      configFile: "package.json (devEngines.runtime)",
    });
  });

  it("reads and validates devEngines.runtime bun version", () => {
    const ws = makeTempDir();
    const ctx = makeContext(ws, null, {
      name: "site",
      devEngines: { runtime: { name: "bun", version: "1.2.3" } },
    });
    const result = detectRuntime(ctx);
    expect(result).toEqual({
      runtime: "bun",
      version: "1.2.3",
      source: "devEngines",
      configFile: "package.json (devEngines.runtime)",
    });
  });

  it("rejects bun lts/* selector from devEngines.runtime", () => {
    const ws = makeTempDir();
    const ctx = makeContext(ws, null, {
      name: "site",
      devEngines: { runtime: { name: "bun", version: "lts/*" } },
    });
    expectPagesError("INVALID_BUN_VERSION", () => detectRuntime(ctx));
  });

  it("uses workspace root devEngines.runtime for monorepo package", () => {
    const ws = makeTempDir();
    mkdirSync(join(ws, "app"), { recursive: true });
    writeJson(join(ws, "package.json"), {
      name: "root",
      workspaces: ["app"],
      devEngines: { runtime: { name: "node", version: "26" } },
    });
    writeJson(join(ws, "app", "package.json"), { name: "app" });
    const ctx = resolveProjectContext({ workingDirectory: "app" }, { GITHUB_WORKSPACE: ws });
    const result = detectRuntime(ctx);
    expect(result.version).toBe("26");
    expect(result.source).toBe("devEngines");
  });

  it("detects conflict between .nvmrc and engines.node", () => {
    const ws = makeTempDir();
    writeVersionFile(ws, ".nvmrc", "26");
    const ctx = makeContext(ws, null, { name: "site", engines: { node: "16" } });
    expectPagesError("RUNTIME_VERSION_CONFLICT", () => detectRuntime(ctx));
  });

  it("accepts explicit node runtime with lts/*", () => {
    const ws = makeTempDir();
    const ctx = makeContext(ws, null, { name: "site" });
    const result = detectRuntime(ctx, "node", "lts/*");
    expect(result.version).toBe("lts/*");
    expect(result.source).toBe("explicit");
  });

  it("accepts explicit node runtime with 26", () => {
    const ws = makeTempDir();
    const ctx = makeContext(ws, null, { name: "site" });
    const result = detectRuntime(ctx, "node", "26");
    expect(result.version).toBe("26");
  });

  it("accepts explicit bun runtime without version (node-version is for Node.js only)", () => {
    const ws = makeTempDir();
    const ctx = makeContext(ws, null, { name: "site" });
    const result = detectRuntime(ctx, "bun", "1.2.3");
    expect(result).toEqual({
      runtime: "bun",
      version: null,
      source: "explicit",
      configFile: null,
    });
  });

  it("does not validate node-version as Bun version when runtime is bun", () => {
    const ws = makeTempDir();
    const ctx = makeContext(ws, null, { name: "site" });
    // node-version input is for Node.js only; invalid Bun version string should not throw.
    const result = detectRuntime(ctx, "bun", "not-a-version");
    expect(result.runtime).toBe("bun");
    expect(result.version).toBeNull();
  });
});
it("does not fail when multiple sources include lts/* and a numeric version", () => {
  const ws = makeTempDir();
  writeVersionFile(ws, ".nvmrc", "lts/*");
  const ctx = makeContext(ws, null, { name: "site", engines: { node: "26" } });
  const result = detectRuntime(ctx);
  expect(result).toEqual({
    runtime: "node",
    version: "lts/*",
    source: "nvmrc",
    configFile: ".nvmrc",
  });
});

it("does not fail when lts/* appears alongside another non-comparable lts selector", () => {
  const ws = makeTempDir();
  writeVersionFile(ws, ".nvmrc", "lts/*");
  const ctx = makeContext(ws, null, {
    name: "site",
    devEngines: { runtime: { name: "node", version: "lts/*" } },
  });
  const result = detectRuntime(ctx);
  expect(result.version).toBe("lts/*");
  expect(result.source).toBe("devEngines");
});
