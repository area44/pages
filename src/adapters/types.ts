import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { FrameworkMatch, ProjectContext } from "@/src/types/index.js";

export interface FrameworkAdapter {
  id: FrameworkMatch["id"];
  detect(context: ProjectContext): FrameworkMatch | null;
}

export function hasDependency(context: ProjectContext, pkgName: string): boolean {
  const pkg = context.packageJson;
  if (!pkg) {
    return false;
  }
  return Boolean(
    pkg.dependencies?.[pkgName] ||
    pkg.devDependencies?.[pkgName] ||
    pkg.peerDependencies?.[pkgName],
  );
}

export function findConfigFile(context: ProjectContext, candidates: string[]): string | null {
  for (const name of candidates) {
    const full = join(context.projectDir, name);
    if (existsSync(full)) {
      return full;
    }
  }
  return null;
}

export function readTextSafe(filePath: string): string | null {
  try {
    return readFileSync(filePath, "utf8");
  } catch {
    return null;
  }
}

export function matchQuotedProperty(content: string, key: string): string | null {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`(?:^|[,{\\s])['"]?${escaped}['"]?\\s*:\\s*['"]([^'"]+)['"]`, "m");
  const match = regex.exec(content);
  return match?.[1] ?? null;
}

export function matchBooleanProperty(content: string, key: string): boolean | null {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`(?:^|[,{\\s])['"]?${escaped}['"]?\\s*:\\s*(true|false)\\b`, "m");
  const match = regex.exec(content);
  if (!match) {
    return null;
  }
  return match[1] === "true";
}

export function sanitizeStaticOutputDir(candidate: string | null): string | null {
  if (!candidate) {
    return null;
  }
  const trimmed = candidate.trim().replace(/^\.\//, "");
  if (trimmed === "" || trimmed === "." || trimmed.includes("..") || trimmed.startsWith("/")) {
    return null;
  }
  return trimmed;
}
