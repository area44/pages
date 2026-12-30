import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type {
  CachePlan,
  PackageManager,
  PackageManagerDetectionResult,
  ProjectContext,
} from "@/src/types/index.js";
import { runCommand } from "@/src/core/process.js";

export function hashLockfile(lockfilePath: string): string {
  const content = readFileSync(lockfilePath);
  return createHash("sha256").update(content).digest("hex");
}

export function buildCacheKeys(
  pm: PackageManager,
  lockfilePath: string,
  nodeVersion: string = process.versions.node,
  platform: string = process.platform,
  arch: string = process.arch,
): { key: string; restoreKeys: string[] } {
  const nodeMajor = nodeVersion.replace(/^v/, "").split(".")[0] || "unknown";
  const lockHash = hashLockfile(lockfilePath);
  const prefix = `area44-pages-${platform}-${arch}-${pm}-node${nodeMajor}`;
  return {
    key: `${prefix}-${lockHash}`,
    restoreKeys: [`${prefix}-`, `area44-pages-${platform}-${arch}-${pm}-`],
  };
}

export function createCachePlan(
  enabled: boolean,
  detection: PackageManagerDetectionResult | null,
  nodeVersion: string = process.versions.node,
): CachePlan {
  if (!enabled) {
    return {
      shouldCache: false,
      key: "",
      restoreKeys: [],
      lockfilePath: null,
      cachePath: null,
      reason: "Caching disabled by cache: false.",
    };
  }

  if (!detection) {
    return {
      shouldCache: false,
      key: "",
      restoreKeys: [],
      lockfilePath: null,
      cachePath: null,
      reason: "No package manager detected; skipping cache.",
    };
  }

  if (!detection.lockfilePath) {
    return {
      shouldCache: false,
      key: "",
      restoreKeys: [],
      lockfilePath: null,
      cachePath: null,
      reason: "No lockfile found; skipping cache to avoid unkeyed cache reuse.",
    };
  }

  const keys = buildCacheKeys(detection.packageManager, detection.lockfilePath, nodeVersion);
  return {
    shouldCache: true,
    key: keys.key,
    restoreKeys: keys.restoreKeys,
    lockfilePath: detection.lockfilePath,
    cachePath: null,
    reason: `Caching ${detection.packageManager} store keyed by lockfile.`,
  };
}

export async function resolvePackageManagerCachePath(
  context: ProjectContext,
  detection: PackageManagerDetectionResult,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string | null> {
  const pm = detection.packageManager;
  const spec: { executable: string; args: string[]; display: string } = (() => {
    switch (pm) {
      case "pnpm":
        return {
          executable: "pnpm",
          args: ["store", "path", "--silent"],
          display: "pnpm store path --silent",
        };
      case "npm":
        return {
          executable: "npm",
          args: ["config", "get", "cache"],
          display: "npm config get cache",
        };
      case "yarn":
        if (detection.yarnGeneration === "berry") {
          return {
            executable: "yarn",
            args: ["config", "get", "cacheFolder"],
            display: "yarn config get cacheFolder",
          };
        }
        return {
          executable: "yarn",
          args: ["cache", "dir"],
          display: "yarn cache dir",
        };
      case "bun":
        return {
          executable: "bun",
          args: ["pm", "cache"],
          display: "bun pm cache",
        };
    }
  })();

  try {
    const result = await runCommand({
      cwd: context.projectDir,
      env,
      stage: "cache",
      displayCommand: spec.display,
      executable: spec.executable,
      args: spec.args,
      captureStdout: true,
    });
    if (result.exitCode !== 0) {
      return null;
    }
    const lines = result.stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    const candidate = lines.at(-1);
    if (!candidate || candidate === "undefined" || candidate === "null") {
      return null;
    }
    return candidate;
  } catch {
    return null;
  }
}
