import type {
  LockfileEvidence,
  PackageManager,
  PackageManagerDetectionResult,
  PackageManagerInput,
  ProjectContext,
} from "@/src/types/index.js";
import { valid } from "semver";
import { PagesError } from "@/src/core/errors.js";
import { findLockfiles } from "@/src/detection/workspace.js";

const MIN_PNPM_MAJOR = 12;
const MIN_BUN_MAJOR = 1;

export interface ParsedPackageManagerField {
  packageManager: PackageManager;
  version: string;
  raw: string;
}

const SUPPORTED_PMS = new Set<string>(["pnpm", "npm", "bun"]);

export function parsePackageManagerField(raw: string): ParsedPackageManagerField {
  const trimmed = raw.trim();
  const match = /^([a-zA-Z0-9._-]+)@([0-9][0-9A-Za-z._-]*)(?:\+[A-Za-z0-9._-]+)?$/.exec(trimmed);
  if (!match) {
    throw new PagesError({
      code: "INVALID_PACKAGE_MANAGER_FIELD",
      stage: "package-manager",
      message: `Invalid packageManager field "${trimmed}" in package.json.`,
      remediation: 'Use the format "<name>@<version>", such as "pnpm@12.0.0" or "npm@10.9.0".',
    });
  }

  const name = match[1]!.toLowerCase();
  const version = match[2]!;

  if (!SUPPORTED_PMS.has(name)) {
    throw new PagesError({
      code: "UNSUPPORTED_PACKAGE_MANAGER_FIELD",
      stage: "package-manager",
      message: `Unsupported packageManager "${name}" declared in package.json.`,
      remediation: "Supported package managers are: pnpm, npm, bun.",
    });
  }

  return {
    packageManager: name as PackageManager,
    version,
    raw: trimmed,
  };
}

function validatePnpmVersion(version: string | null): void {
  if (version === null) {
    return;
  }
  if (!valid(version)) {
    throw new PagesError({
      code: "UNSUPPORTED_PNPM_VERSION",
      stage: "package-manager",
      message: `Invalid pnpm version "${version}".`,
      remediation: `Specify a valid pnpm version (e.g. 12.0.0).`,
    });
  }
  const major = Number.parseInt(version.split(".")[0] ?? "", 10);
  if (Number.isNaN(major) || major < MIN_PNPM_MAJOR) {
    throw new PagesError({
      code: "UNSUPPORTED_PNPM_VERSION",
      stage: "package-manager",
      message: `pnpm version "${version}" is not supported. area44/pages requires pnpm ${MIN_PNPM_MAJOR} or newer.`,
      remediation: `Update the packageManager field or lockfile to pnpm@${MIN_PNPM_MAJOR} or newer, or explicitly set package-manager to a supported value.`,
    });
  }
}

function validateBunVersion(version: string | null): void {
  if (version === null) {
    return;
  }
  if (!valid(version)) {
    throw new PagesError({
      code: "UNSUPPORTED_BUN_VERSION",
      stage: "package-manager",
      message: `Invalid Bun version "${version}".`,
      remediation: `Specify a valid Bun version (e.g. 1.0.0).`,
    });
  }
  const major = Number.parseInt(version.split(".")[0] ?? "", 10);
  if (Number.isNaN(major) || major < MIN_BUN_MAJOR) {
    throw new PagesError({
      code: "UNSUPPORTED_BUN_VERSION",
      stage: "package-manager",
      message: `Bun version "${version}" is not supported. area44/pages requires Bun ${MIN_BUN_MAJOR} or newer.`,
      remediation: `Update the packageManager field or lockfile to Bun@${MIN_BUN_MAJOR} or newer, or explicitly set package-manager to a supported value.`,
    });
  }
}

function selectLockfileForPm(
  evidence: LockfileEvidence[],
  pm: PackageManager,
): LockfileEvidence | null {
  const matching = evidence.filter((entry) => entry.packageManager === pm);
  if (matching.length === 0) {
    return null;
  }
  // Prefer project-level lockfile if present; otherwise workspace-root lockfile.
  const projectLevel = matching.find((entry) => entry.location === "project");
  if (projectLevel) {
    return projectLevel;
  }
  return matching[0]!;
}

export function hasProjectDependencies(context: ProjectContext): boolean {
  const pkg = context.packageJson ?? context.workspaceRootPackageJson;
  if (!pkg) {
    return false;
  }
  return (
    Object.keys(pkg.dependencies ?? {}).length > 0 ||
    Object.keys(pkg.devDependencies ?? {}).length > 0 ||
    Object.keys(pkg.peerDependencies ?? {}).length > 0
  );
}

// Normalize devEngines.packageManager (string or { name, version }) into the
// "<name>@<version>" form used by the packageManager field so equivalent
// declarations are not reported as a conflict.
function normalizeDevEnginesPackageManager(
  value: string | { name?: string; version?: string; onFail?: string } | undefined,
): string | undefined {
  if (typeof value === "string") {
    return value;
  }
  if (value && typeof value === "object" && value.name) {
    return value.version ? `${value.name}@${value.version}` : value.name;
  }
  return undefined;
}

export function detectPackageManager(
  context: ProjectContext,
  explicitInput: PackageManagerInput,
): PackageManagerDetectionResult {
  // Prefer devEngines.packageManager when present, fall back to packageManager field.
  function readPmField(pkg: typeof context.packageJson): string | undefined {
    const de = pkg?.devEngines?.packageManager;
    if (typeof de === "string") {
      return de;
    }
    if (de && typeof de === "object" && de.name) {
      return de.version ? `${de.name}@${de.version}` : de.name;
    }
    return pkg?.packageManager;
  }
  const projectPmRaw = readPmField(context.packageJson);
  const rootPmRaw = context.isMonorepoPackage
    ? readPmField(context.workspaceRootPackageJson)
    : undefined;

  // Conflict: both devEngines.packageManager and packageManager declared with different values.
  // devEngines.packageManager may be a string or an object { name, version }; normalize before comparing
  // so equivalent declarations (e.g. "pnpm@12.21.0" vs { name: "pnpm", version: "12.21.0" }) are not flagged.
  const devEnginesPm = normalizeDevEnginesPackageManager(
    context.packageJson?.devEngines?.packageManager,
  );
  if (
    explicitInput === "auto" &&
    devEnginesPm &&
    context.packageJson?.packageManager &&
    devEnginesPm !== context.packageJson.packageManager
  ) {
    throw new PagesError({
      code: "PACKAGE_MANAGER_CONFLICT",
      stage: "package-manager",
      message: `Conflicting packageManager evidence: devEngines declares "${devEnginesPm}" but packageManager declares "${context.packageJson.packageManager}".`,
      remediation:
        "Align devEngines.packageManager and packageManager, or explicitly set package-manager input.",
    });
  }

  let projectPm: ParsedPackageManagerField | null = null;
  let rootPm: ParsedPackageManagerField | null = null;
  try {
    projectPm = projectPmRaw ? parsePackageManagerField(projectPmRaw) : null;
    rootPm = rootPmRaw ? parsePackageManagerField(rootPmRaw) : null;
  } catch (error) {
    if (explicitInput === "auto") {
      throw error;
    }
  }

  if (projectPm && rootPm && projectPm.packageManager !== rootPm.packageManager) {
    if (explicitInput === "auto") {
      throw new PagesError({
        code: "PACKAGE_MANAGER_CONFLICT",
        stage: "package-manager",
        message: `Conflicting packageManager fields: project declares "${projectPm.raw}" but workspace root declares "${rootPm.raw}".`,
        remediation:
          "Align packageManager fields or explicitly set the package-manager input to override detection.",
      });
    }
  }

  const declaredPm = projectPm ?? rootPm;
  const lockfileRoot = context.isMonorepoPackage
    ? (context.monorepoRoot ?? context.workspaceRoot)
    : context.projectDir;
  const lockfiles = findLockfiles(context.projectDir, lockfileRoot);

  const lockfilePms = [...new Set(lockfiles.map((l: LockfileEvidence) => l.packageManager))];
  const lockfileSummary = lockfiles
    .map((l: LockfileEvidence) => `${l.fileName} (${l.location})`)
    .join(", ");

  const buildResult = (
    pm: PackageManager,
    version: string | null,
    source: PackageManagerDetectionResult["source"],
    warning: string | null,
  ): PackageManagerDetectionResult => {
    if (pm === "pnpm") {
      validatePnpmVersion(version);
    } else if (pm === "bun") {
      validateBunVersion(version);
    }
    const chosenLockfile = selectLockfileForPm(lockfiles, pm);
    return {
      packageManager: pm,
      version,
      source,
      lockfilePath: chosenLockfile?.filePath ?? null,
      lockfileName: chosenLockfile?.fileName ?? null,
      warning,
    };
  };

  // Explicit override provided by user.
  if (explicitInput !== "auto") {
    const conflicts: string[] = [];
    if (declaredPm && declaredPm.packageManager !== explicitInput) {
      conflicts.push(`packageManager field declares "${declaredPm.raw}"`);
    }
    const otherLockfilePms = lockfilePms.filter((pm) => pm !== explicitInput);
    if (otherLockfilePms.length > 0) {
      conflicts.push(`found lockfiles: ${lockfileSummary}`);
    }

    if (conflicts.length > 0) {
      const warning = `Explicit package-manager "${explicitInput}" overrides detected evidence (${conflicts.join("; ")}).`;
      return buildResult(explicitInput, null, "explicit-override", warning);
    }

    const version =
      declaredPm && declaredPm.packageManager === explicitInput ? declaredPm.version : null;
    return buildResult(explicitInput, version, "explicit", null);
  }

  // Automatic detection: check metadata and lockfile agreement first.
  if (declaredPm) {
    const otherLockfilePms = lockfilePms.filter((pm) => pm !== declaredPm.packageManager);
    if (otherLockfilePms.length > 0) {
      throw new PagesError({
        code: "PACKAGE_MANAGER_CONFLICT",
        stage: "package-manager",
        message: `Conflicting package manager evidence: packageManager declares "${declaredPm.raw}", but lockfiles indicate ${otherLockfilePms.join(", ")} (${lockfileSummary}).`,
        remediation: `Remove the stale lockfile(s), update packageManager, or explicitly set package-manager: ${declaredPm.packageManager}.`,
      });
    }
    return buildResult(declaredPm.packageManager, declaredPm.version, "packageManager", null);
  }

  if (lockfilePms.length > 1) {
    throw new PagesError({
      code: "PACKAGE_MANAGER_AMBIGUOUS",
      stage: "package-manager",
      message: `Multiple package manager lockfiles detected: ${lockfileSummary}.`,
      remediation:
        "Keep a single lockfile, declare a packageManager field in package.json, or set package-manager explicitly.",
    });
  }

  if (lockfilePms.length === 1) {
    return buildResult(lockfilePms[0]!, null, "lockfile", null);
  }

  throw new PagesError({
    code: "PACKAGE_MANAGER_NOT_DETECTED",
    stage: "package-manager",
    message:
      "Could not detect package manager: no packageManager field or supported lockfile (pnpm-lock.yaml, package-lock.json, bun.lock) was found.",
    remediation:
      "Commit a lockfile, add a packageManager field to package.json, or set the package-manager input explicitly.",
  });
}
