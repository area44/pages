import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { LockfileEvidence, PackageJson, PackageManager } from "../types/index.js";
import { PagesError } from "../core/errors.js";
import { isSameOrInside } from "../core/paths.js";

export const LOCKFILE_CANDIDATES: ReadonlyArray<{
  fileName: string;
  packageManager: PackageManager;
}> = [
  { fileName: "pnpm-lock.yaml", packageManager: "pnpm" },
  { fileName: "package-lock.json", packageManager: "npm" },
  { fileName: "yarn.lock", packageManager: "yarn" },
  { fileName: "bun.lock", packageManager: "bun" },
  { fileName: "bun.lockb", packageManager: "bun" },
];

export function readPackageJson(packageJsonPath: string): PackageJson | null {
  if (!existsSync(packageJsonPath)) {
    return null;
  }

  let raw: string;
  try {
    raw = readFileSync(packageJsonPath, "utf8");
  } catch (error) {
    throw new PagesError({
      code: "PACKAGE_JSON_READ_FAILED",
      stage: "context",
      message: `Failed to read ${packageJsonPath}.`,
      remediation: "Verify file permissions and path validity.",
      cause: error,
    });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new PagesError({
      code: "PACKAGE_JSON_INVALID",
      stage: "context",
      message: `Invalid JSON in ${packageJsonPath}.`,
      remediation: "Fix JSON syntax errors in package.json.",
      cause: error,
    });
  }

  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new PagesError({
      code: "PACKAGE_JSON_INVALID",
      stage: "context",
      message: `Expected an object in ${packageJsonPath}.`,
      remediation: "Ensure package.json contains a top-level JSON object.",
    });
  }

  return parsed as PackageJson;
}

export function findAncestorDirs(startDir: string, stopDir: string): string[] {
  const dirs: string[] = [];
  let current = resolve(startDir);
  const boundary = resolve(stopDir);

  while (isSameOrInside(current, boundary)) {
    dirs.push(current);
    if (current === boundary) {
      break;
    }
    const parent = dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }

  return dirs;
}

export function hasWorkspaceMarker(dir: string): boolean {
  if (existsSync(join(dir, "pnpm-workspace.yaml"))) {
    return true;
  }
  const pkg = readPackageJson(join(dir, "package.json"));
  if (!pkg) {
    return false;
  }
  if (Array.isArray(pkg.workspaces) && pkg.workspaces.length > 0) {
    return true;
  }
  if (
    pkg.workspaces &&
    typeof pkg.workspaces === "object" &&
    !Array.isArray(pkg.workspaces) &&
    Array.isArray(pkg.workspaces.packages) &&
    pkg.workspaces.packages.length > 0
  ) {
    return true;
  }
  return false;
}

export function findLockfiles(projectDir: string, workspaceRoot: string): LockfileEvidence[] {
  const dirs = findAncestorDirs(projectDir, workspaceRoot);
  const evidence: LockfileEvidence[] = [];

  for (const dir of dirs) {
    const location: "project" | "workspace-root" =
      dir === resolve(projectDir) ? "project" : "workspace-root";
    for (const candidate of LOCKFILE_CANDIDATES) {
      const filePath = join(dir, candidate.fileName);
      if (existsSync(filePath)) {
        evidence.push({
          packageManager: candidate.packageManager,
          fileName: candidate.fileName,
          filePath,
          location,
        });
      }
    }
  }

  return evidence;
}
