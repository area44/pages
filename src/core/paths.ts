import { existsSync, lstatSync, realpathSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import type { Stage } from "@/src/types/index.js";
import { PagesError } from "@/src/core/errors.js";

export function assertNoNullByte(value: string, label: string, stage: Stage): void {
  if (value.includes("\0")) {
    throw new PagesError({
      code: "UNSAFE_PATH",
      stage,
      message: `${label} contains a null byte.`,
      remediation: "Remove invalid characters from the configured path.",
    });
  }
}

export function isSameOrInside(candidate: string, boundary: string): boolean {
  const rel = relative(boundary, candidate);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

export function isStrictlyInside(candidate: string, boundary: string): boolean {
  const rel = relative(boundary, candidate);
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
}

export function toPosixPath(value: string): string {
  return value.split(sep).join("/");
}

export function resolveSafeRealPath(targetPath: string, stage: Stage, label: string): string {
  assertNoNullByte(targetPath, label, stage);
  try {
    return realpathSync(targetPath);
  } catch (error) {
    throw new PagesError({
      code: "PATH_NOT_FOUND",
      stage,
      message: `${label} does not exist or cannot be resolved: ${targetPath}`,
      remediation: "Verify the configured path exists and is accessible.",
      cause: error,
    });
  }
}

export function resolveWithinBoundary(
  baseDir: string,
  inputPath: string,
  boundaryDir: string,
  stage: Stage,
  label: string,
): string {
  assertNoNullByte(inputPath, label, stage);
  const resolved = isAbsolute(inputPath) ? resolve(inputPath) : resolve(baseDir, inputPath);
  if (!isSameOrInside(resolved, boundaryDir)) {
    throw new PagesError({
      code: "PATH_ESCAPE",
      stage,
      message: `${label} "${inputPath}" escapes the permitted boundary (${boundaryDir}).`,
      remediation: "Use a path inside the repository workspace.",
    });
  }
  return resolved;
}

export function containsPathSegment(
  targetPath: string,
  boundaryDir: string,
  segment: string,
): boolean {
  const rel = relative(boundaryDir, targetPath);
  if (rel.startsWith("..") || isAbsolute(rel)) {
    return false;
  }
  return rel.split(sep).includes(segment);
}

export function isSymlink(targetPath: string): boolean {
  if (!existsSync(targetPath)) {
    try {
      return lstatSync(targetPath).isSymbolicLink();
    } catch {
      return false;
    }
  }
  return lstatSync(targetPath).isSymbolicLink();
}
