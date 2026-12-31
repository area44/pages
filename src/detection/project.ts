import { existsSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import type { ActionInputs, ProjectContext } from "@/src/types/index.js";
import { PagesError } from "@/src/core/errors.js";
import {
  isSameOrInside,
  resolveSafeRealPath,
  resolveWithinBoundary,
  toPosixPath,
} from "@/src/core/paths.js";
import { hasWorkspaceMarker, readPackageJson } from "@/src/detection/workspace.js";

export function resolveProjectContext(
  inputs: Pick<ActionInputs, "workingDirectory">,
  env: NodeJS.ProcessEnv = process.env,
): ProjectContext {
  const rawWorkspace = env.GITHUB_WORKSPACE || process.cwd();
  const workspaceRoot = resolveSafeRealPath(resolve(rawWorkspace), "context", "Workspace root");

  if (!statSync(workspaceRoot).isDirectory()) {
    throw new PagesError({
      code: "WORKSPACE_NOT_DIRECTORY",
      stage: "context",
      message: `Workspace root is not a directory: ${workspaceRoot}`,
    });
  }

  const candidateProjectDir = resolveWithinBoundary(
    workspaceRoot,
    inputs.workingDirectory,
    workspaceRoot,
    "context",
    "working-directory",
  );

  if (!existsSync(candidateProjectDir)) {
    throw new PagesError({
      code: "WORKING_DIRECTORY_MISSING",
      stage: "context",
      message: `working-directory does not exist: ${inputs.workingDirectory}`,
      remediation: "Set working-directory to an existing directory inside the repository.",
    });
  }

  const projectDir = resolveSafeRealPath(candidateProjectDir, "context", "working-directory");

  if (!isSameOrInside(projectDir, workspaceRoot)) {
    throw new PagesError({
      code: "WORKING_DIRECTORY_SYMLINK_ESCAPE",
      stage: "context",
      message: `working-directory "${inputs.workingDirectory}" resolves outside the workspace root via symlink.`,
      remediation: "Point working-directory to a real directory inside the repository workspace.",
    });
  }

  if (!statSync(projectDir).isDirectory()) {
    throw new PagesError({
      code: "WORKING_DIRECTORY_NOT_DIRECTORY",
      stage: "context",
      message: `working-directory is not a directory: ${inputs.workingDirectory}`,
      remediation: "Set working-directory to a directory, not a file.",
    });
  }

  const relWorkingDir = toPosixPath(relative(workspaceRoot, projectDir)) || ".";
  const isMonorepoPackage = projectDir !== workspaceRoot && hasWorkspaceMarker(workspaceRoot);

  const packageJsonPathCandidate = join(projectDir, "package.json");
  const packageJson = readPackageJson(packageJsonPathCandidate);
  const packageJsonPath = packageJson !== null ? packageJsonPathCandidate : null;

  const workspaceRootPkgCandidate = join(workspaceRoot, "package.json");
  const workspaceRootPackageJson = isMonorepoPackage
    ? readPackageJson(workspaceRootPkgCandidate)
    : packageJson;
  const workspaceRootPackageJsonPath =
    workspaceRootPackageJson !== null ? workspaceRootPkgCandidate : null;

  let configFiles: string[] = [];
  try {
    configFiles = readdirSync(projectDir).filter(
      (name) => name !== "node_modules" && name !== ".git",
    );
  } catch {
    configFiles = [];
  }

  return {
    workspaceRoot,
    projectDir,
    relativeWorkingDirectory: relWorkingDir,
    isMonorepoPackage,
    packageJsonPath,
    packageJson,
    workspaceRootPackageJsonPath,
    workspaceRootPackageJson,
    configFiles,
  };
}
