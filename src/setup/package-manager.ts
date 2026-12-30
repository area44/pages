import type { PackageManagerDetectionResult } from "@/src/types/index.js";

export interface PackageManagerSetupPlan {
  setupPnpm: boolean;
  pnpmVersion: string | null;
  setupBun: boolean;
  bunVersion: string | null;
  setupNodePackageManager: boolean; // npm or yarn come with Node.js
}

export function resolvePackageManagerSetupPlan(
  detection: PackageManagerDetectionResult | null,
): PackageManagerSetupPlan {
  if (!detection) {
    return {
      setupPnpm: false,
      pnpmVersion: null,
      setupBun: false,
      bunVersion: null,
      setupNodePackageManager: false,
    };
  }

  const setupPnpm = detection.packageManager === "pnpm";
  const setupBun = detection.packageManager === "bun";
  const setupNodePackageManager =
    detection.packageManager === "npm" || detection.packageManager === "yarn";

  return {
    setupPnpm,
    pnpmVersion: setupPnpm ? detection.version : null,
    setupBun,
    bunVersion: setupBun ? detection.version : null,
    setupNodePackageManager,
  };
}

export function getPnpmSetupVersion(plan: PackageManagerSetupPlan): string | null {
  return plan.pnpmVersion;
}

export function getBunSetupVersion(plan: PackageManagerSetupPlan): string | null {
  return plan.bunVersion;
}
