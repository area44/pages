import { existsSync, lstatSync, readdirSync, realpathSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import type { BuildPlan, OutputValidationResult, ProjectContext } from "@/src/types/index.js";
import { PagesError } from "@/src/core/errors.js";
import {
  containsPathSegment,
  isSameOrInside,
  resolveWithinBoundary,
  toPosixPath,
} from "@/src/core/paths.js";

export function resolveExpectedOutputDir(outputDirInput: string, buildPlan: BuildPlan): string {
  const normalized = outputDirInput.trim();
  if (normalized.toLowerCase() !== "auto") {
    return normalized;
  }
  if (buildPlan.defaultOutputDir) {
    return buildPlan.defaultOutputDir;
  }
  throw new PagesError({
    code: "OUTPUT_DIR_UNRESOLVED",
    stage: "output-validation",
    message:
      "Could not determine the static output directory automatically for this build strategy.",
    remediation: "Set the output-dir input explicitly (for example, dist, build, or out).",
  });
}

function inspectDirectoryEntries(
  currentDir: string,
  rootOutputRealPath: string,
  workspaceRoot: string,
): { fileCount: number; symlinkWarnings: string[] } {
  let fileCount = 0;
  const symlinkWarnings: string[] = [];

  for (const entry of readdirSync(currentDir)) {
    const fullPath = join(currentDir, entry);
    const lstat = lstatSync(fullPath);

    if (lstat.isSymbolicLink()) {
      let targetReal: string;
      try {
        targetReal = realpathSync(fullPath);
      } catch (error) {
        throw new PagesError({
          code: "OUTPUT_BROKEN_SYMLINK",
          stage: "output-validation",
          message: `Output directory contains a broken symlink: ${toPosixPath(relative(rootOutputRealPath, fullPath))}`,
          remediation: "Remove broken symlinks from the static build output.",
          cause: error,
        });
      }

      if (
        !isSameOrInside(targetReal, rootOutputRealPath) ||
        !isSameOrInside(targetReal, workspaceRoot)
      ) {
        throw new PagesError({
          code: "OUTPUT_SYMLINK_ESCAPE",
          stage: "output-validation",
          message: `Output directory contains a symlink escaping the output boundary: ${toPosixPath(relative(rootOutputRealPath, fullPath))}`,
          remediation:
            "Copy required assets into the output directory instead of symlinking outside it.",
        });
      }

      const targetStat = statSync(targetReal);
      if (targetStat.isFile()) {
        fileCount += 1;
      } else if (targetStat.isDirectory()) {
        symlinkWarnings.push(
          `Output contains symlinked directory "${toPosixPath(relative(rootOutputRealPath, fullPath))}" pointing inside the output directory.`,
        );
      }
      continue;
    }

    if (lstat.isDirectory()) {
      const nested = inspectDirectoryEntries(fullPath, rootOutputRealPath, workspaceRoot);
      fileCount += nested.fileCount;
      symlinkWarnings.push(...nested.symlinkWarnings);
    } else if (lstat.isFile()) {
      fileCount += 1;
    }
  }

  return { fileCount, symlinkWarnings };
}

export function validateOutputDirectory(
  context: ProjectContext,
  outputDirValue: string,
): OutputValidationResult {
  const candidate = resolveWithinBoundary(
    context.projectDir,
    outputDirValue,
    context.workspaceRoot,
    "output-validation",
    "output-dir",
  );

  // Reject unsafe well-known paths even before checking existence.
  if (candidate === context.workspaceRoot) {
    throw new PagesError({
      code: "OUTPUT_DIR_UNSAFE",
      stage: "output-validation",
      message: "output-dir cannot be the repository/workspace root.",
      remediation: "Build static files into a dedicated subdirectory such as dist, build, or out.",
    });
  }

  if (containsPathSegment(candidate, context.workspaceRoot, ".git")) {
    throw new PagesError({
      code: "OUTPUT_DIR_UNSAFE",
      stage: "output-validation",
      message: "output-dir cannot be or reside inside .git.",
      remediation: "Choose a dedicated static output subdirectory such as dist, build, or out.",
    });
  }

  if (containsPathSegment(candidate, context.workspaceRoot, "node_modules")) {
    throw new PagesError({
      code: "OUTPUT_DIR_UNSAFE",
      stage: "output-validation",
      message: "output-dir cannot be or reside inside node_modules.",
      remediation: "Choose a dedicated static output subdirectory such as dist, build, or out.",
    });
  }

  if (!existsSync(candidate)) {
    throw new PagesError({
      code: "OUTPUT_DIR_MISSING",
      stage: "output-validation",
      message: `Output directory does not exist: ${outputDirValue} (resolved to ${candidate})`,
      remediation:
        "Verify the build writes static files to this directory, or set output-dir to the actual build output path.",
    });
  }

  let resolvedReal: string;
  try {
    resolvedReal = realpathSync(candidate);
  } catch (error) {
    throw new PagesError({
      code: "OUTPUT_DIR_MISSING",
      stage: "output-validation",
      message: `Output directory could not be resolved: ${outputDirValue}`,
      remediation: "Ensure the output directory exists and does not contain broken symlinks.",
      cause: error,
    });
  }

  if (!isSameOrInside(resolvedReal, context.workspaceRoot)) {
    throw new PagesError({
      code: "OUTPUT_SYMLINK_ESCAPE",
      stage: "output-validation",
      message: `output-dir "${outputDirValue}" resolves outside the workspace root via symlink.`,
      remediation: "Output must be a real directory inside the repository workspace.",
    });
  }

  if (resolvedReal === context.workspaceRoot) {
    throw new PagesError({
      code: "OUTPUT_DIR_UNSAFE",
      stage: "output-validation",
      message: "output-dir resolves to the repository/workspace root.",
      remediation: "Build static files into a dedicated subdirectory such as dist, build, or out.",
    });
  }

  if (containsPathSegment(resolvedReal, context.workspaceRoot, ".git")) {
    throw new PagesError({
      code: "OUTPUT_DIR_UNSAFE",
      stage: "output-validation",
      message: "output-dir resolves inside .git.",
      remediation: "Choose a dedicated static output subdirectory such as dist, build, or out.",
    });
  }

  if (containsPathSegment(resolvedReal, context.workspaceRoot, "node_modules")) {
    throw new PagesError({
      code: "OUTPUT_DIR_UNSAFE",
      stage: "output-validation",
      message: "output-dir resolves inside node_modules.",
      remediation: "Choose a dedicated static output subdirectory such as dist, build, or out.",
    });
  }

  const stats = statSync(resolvedReal);
  if (!stats.isDirectory()) {
    throw new PagesError({
      code: "OUTPUT_DIR_NOT_DIRECTORY",
      stage: "output-validation",
      message: `output-dir is not a directory: ${outputDirValue}`,
      remediation:
        "Point output-dir to the directory containing built static files, not a single file.",
    });
  }

  const inspection = inspectDirectoryEntries(resolvedReal, resolvedReal, context.workspaceRoot);
  if (inspection.fileCount === 0) {
    throw new PagesError({
      code: "OUTPUT_DIR_EMPTY",
      stage: "output-validation",
      message: `Output directory is empty: ${outputDirValue}`,
      remediation: "Ensure your build generates at least one publishable static file.",
    });
  }

  const warnings: string[] = [...inspection.symlinkWarnings];
  const hasIndexHtml = existsSync(join(resolvedReal, "index.html"));
  if (!hasIndexHtml) {
    warnings.push(
      `No index.html found at the root of "${toPosixPath(relative(context.workspaceRoot, resolvedReal))}". Verify this is intentional for your static site.`,
    );
  }

  return {
    resolvedPath: resolvedReal,
    relativeToWorkspace: toPosixPath(relative(context.workspaceRoot, resolve(resolvedReal))),
    relativeToProject: toPosixPath(relative(context.projectDir, resolve(resolvedReal))),
    fileCount: inspection.fileCount,
    hasIndexHtml,
    warnings,
  };
}
