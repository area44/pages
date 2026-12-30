import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildCacheKeys, createCachePlan } from "../../src/pages/cache.js";

const tempDirs: string[] = [];

function makeLockfile(content: string): string {
  const dir = mkdtempSync(join(tmpdir(), "area44-pages-cache-"));
  tempDirs.push(dir);
  const filePath = join(dir, "pnpm-lock.yaml");
  writeFileSync(filePath, content, "utf8");
  return filePath;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("cache planning", () => {
  it("produces deterministic lockfile-hashed keys that change with lockfile content", () => {
    const lockA = makeLockfile("lockfileVersion: '9.0'\n# A\n");
    const lockB = makeLockfile("lockfileVersion: '9.0'\n# B\n");

    const keysA1 = buildCacheKeys("pnpm", lockA, "22.23.5", "linux", "x64");
    const keysA2 = buildCacheKeys("pnpm", lockA, "22.23.5", "linux", "x64");
    const keysB = buildCacheKeys("pnpm", lockB, "22.23.5", "linux", "x64");

    expect(keysA1.key).toBe(keysA2.key);
    expect(keysA1.key).not.toBe(keysB.key);
    expect(keysA1.key).toContain("area44-pages-linux-x64-pnpm-node22-");
    expect(keysA1.restoreKeys).toEqual([
      "area44-pages-linux-x64-pnpm-node22-",
      "area44-pages-linux-x64-pnpm-",
    ]);
  });

  it("disables caching when cache: false or lockfile is missing", () => {
    const lock = makeLockfile("lockfileVersion: '9.0'\n");
    const detection = {
      packageManager: "pnpm" as const,
      version: "12.21.0",
      source: "packageManager" as const,
      lockfilePath: lock,
      lockfileName: "pnpm-lock.yaml",
      yarnGeneration: null,
      warning: null,
    };

    expect(createCachePlan(false, detection, "22.23.5").shouldCache).toBe(false);
    expect(createCachePlan(true, { ...detection, lockfilePath: null }, "22.23.5").shouldCache).toBe(
      false,
    );
    expect(createCachePlan(true, detection, "22.23.5").shouldCache).toBe(true);
  });
});
