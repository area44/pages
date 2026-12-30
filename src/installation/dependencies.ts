import type {
  InstallPlan,
  PackageManager,
  PackageManagerDetectionResult,
  ProjectContext,
} from "@/src/types/index.js";
import { PagesError } from "@/src/core/errors.js";

const INSTALL_SHORTHANDS = new Map<string, PackageManager>([
  ["pnpm install", "pnpm"],
  ["npm ci", "npm"],
  ["yarn install", "yarn"],
  ["bun install", "bun"],
]);

export function resolveInstallShorthand(command: string): PackageManager | null {
  return INSTALL_SHORTHANDS.get(command.trim().replace(/\s+/g, " ")) ?? null;
}

function buildImmutableArgs(
  pm: PackageManager,
  yarnGeneration: "classic" | "berry" | null,
): { executable: string; args: string[]; display: string } {
  switch (pm) {
    case "pnpm":
      return {
        executable: "pnpm",
        args: ["install", "--frozen-lockfile"],
        display: "pnpm install --frozen-lockfile",
      };
    case "npm":
      return {
        executable: "npm",
        args: ["ci"],
        display: "npm ci",
      };
    case "yarn":
      if (yarnGeneration === "berry") {
        return {
          executable: "yarn",
          args: ["install", "--immutable"],
          display: "yarn install --immutable",
        };
      }
      return {
        executable: "yarn",
        args: ["install", "--frozen-lockfile"],
        display: "yarn install --frozen-lockfile",
      };
    case "bun":
      return {
        executable: "bun",
        args: ["install", "--frozen-lockfile"],
        display: "bun install --frozen-lockfile",
      };
  }
}

export function resolveInstallPlan(
  context: ProjectContext,
  detection: PackageManagerDetectionResult,
  installCommandInput: string,
): InstallPlan {
  const normalized = installCommandInput.trim();
  const cwd = context.projectDir;

  if (normalized.toLowerCase() !== "auto") {
    const shorthandPm = resolveInstallShorthand(normalized);
    if (shorthandPm === null) {
      return {
        mode: "custom",
        packageManager: detection.packageManager,
        displayCommand: normalized,
        shellCommand: normalized,
        cwd,
        usesImmutableFlag: false,
      };
    }

    if (shorthandPm !== detection.packageManager) {
      throw new PagesError({
        code: "INSTALL_SHORTHAND_MISMATCH",
        stage: "install",
        message: `install-command "${normalized}" targets ${shorthandPm}, but detected package manager is ${detection.packageManager}.`,
        remediation: `Use the matching install shorthand for ${detection.packageManager}, set package-manager: ${shorthandPm}, or leave install-command as "auto".`,
      });
    }

    if (!detection.lockfilePath) {
      throw new PagesError({
        code: "LOCKFILE_MISSING",
        stage: "install",
        message: `Immutable install "${normalized}" requires a lockfile for ${shorthandPm}, but none was found in the project or workspace root.`,
        remediation: `Commit a lockfile for ${shorthandPm} or provide an explicit custom install-command if lockfile-free install is intended.`,
      });
    }

    const immutable = buildImmutableArgs(shorthandPm, detection.yarnGeneration);
    return {
      mode: "shorthand",
      packageManager: shorthandPm,
      displayCommand: immutable.display,
      executable: immutable.executable,
      args: immutable.args,
      cwd,
      usesImmutableFlag: true,
    };
  }

  if (!detection.lockfilePath) {
    throw new PagesError({
      code: "LOCKFILE_MISSING",
      stage: "install",
      message: `No lockfile found for ${detection.packageManager}; refusing to run a non-reproducible install automatically.`,
      remediation: `Commit the lockfile for ${detection.packageManager}, or explicitly provide a custom install-command.`,
    });
  }

  const immutable = buildImmutableArgs(detection.packageManager, detection.yarnGeneration);
  return {
    mode: "auto",
    packageManager: detection.packageManager,
    displayCommand: immutable.display,
    executable: immutable.executable,
    args: immutable.args,
    cwd,
    usesImmutableFlag: true,
  };
}

export function needsInstall(
  detection: PackageManagerDetectionResult | null,
  installCommand: string,
  hasProjectDependencies: boolean,
): boolean {
  if (!detection) {
    return false;
  }
  if (installCommand.toLowerCase() !== "auto") {
    return true;
  }
  return hasProjectDependencies;
}
