import type { RuntimeDetectionResult } from "@/src/types/index.js";

export interface RuntimeSetupPlan {
  setupNode: boolean;
  nodeVersion: string | null;
  setupBun: boolean;
  bunVersion: string | null;
}

export function resolveRuntimeSetupPlan(
  runtime: RuntimeDetectionResult,
  packageManager: string | null,
): RuntimeSetupPlan {
  // Match action orchestration: Node is needed for Node runtime or when an npm package manager is used.
  // Bun runtime must not pull Node in when there is no package manager / build need.
  const setupNode =
    packageManager !== null && (runtime.runtime === "node" || packageManager === "npm");
  const setupBun = runtime.runtime === "bun" || packageManager === "bun";

  return {
    setupNode,
    nodeVersion: runtime.version,
    setupBun,
    bunVersion: runtime.runtime === "bun" ? runtime.version : null,
  };
}

export function getNodeSetupInputs(plan: RuntimeSetupPlan): Record<string, string> {
  const inputs: Record<string, string> = {};
  if (plan.setupNode && plan.nodeVersion) {
    inputs["node-version"] = plan.nodeVersion;
  }
  return inputs;
}

export function getBunSetupInputs(plan: RuntimeSetupPlan): Record<string, string> {
  const inputs: Record<string, string> = {};
  if (plan.setupBun && plan.bunVersion) {
    inputs["bun-version"] = plan.bunVersion;
  }
  return inputs;
}
