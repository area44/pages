import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ActionOutputs, PackageManagerDetectionResult } from "@/src/types/index.js";
import { isPagesError, PagesError } from "@/src/core/errors.js";
import { parseInputs, parsePhase } from "@/src/core/inputs.js";
import { createLogger } from "@/src/core/logger.js";
import { setOutputs } from "@/src/core/outputs.js";
import { readPagesEnv, exportPagesEnv } from "@/src/core/env.js";
import { resolveProjectContext } from "@/src/detection/project.js";
import { detectRuntime } from "@/src/detection/runtime.js";
import { detectPackageManager, hasProjectDependencies } from "@/src/detection/package-manager.js";
import { buildCacheKeys } from "@/src/pages/cache.js";
import { resolveInstallPlan } from "@/src/installation/dependencies.js";
import { runInstall } from "@/src/install/installer.js";
import { resolveBuildPlan, runBuild } from "@/src/build/command.js";
import { resolveRuntimeSetupPlan } from "@/src/setup/runtime.js";
import {
  resolveExpectedOutputDir,
  validateOutputDirectory,
} from "@/src/pages/output-validation.js";

function hasBuildScript(context: ReturnType<typeof resolveProjectContext>): boolean {
  const pkg = context.packageJson ?? context.workspaceRootPackageJson;
  return Boolean(pkg?.scripts?.build?.trim());
}

function tryDetectPackageManager(
  inputs: ReturnType<typeof parseInputs>,
  context: ReturnType<typeof resolveProjectContext>,
): PackageManagerDetectionResult | null {
  const needsPm =
    hasProjectDependencies(context) ||
    hasBuildScript(context) ||
    inputs.packageManager !== "auto" ||
    inputs.installCommand.toLowerCase() !== "auto";

  if (!needsPm) {
    return null;
  }
  return detectPackageManager(context, inputs.packageManager);
}

export async function main(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const logger = createLogger(env);
  const phase = parsePhase(env);
  const inputs = parseInputs(env);
  const context = resolveProjectContext(inputs, env);

  const runtimeDetection = detectRuntime(context, inputs.runtime, inputs.nodeVersion);
  const pmDetection = tryDetectPackageManager(inputs, context);

  // Fail early if pnpm is detected without a version, since pnpm/setup
  // requires an explicit version when no packageManager field is present.
  if (pmDetection?.packageManager === "pnpm" && !pmDetection.version) {
    throw new PagesError({
      code: "PNPM_VERSION_MISSING",
      stage: "package-manager",
      message:
        "pnpm was detected but no version was declared. pnpm/setup requires an explicit version.",
      remediation:
        'Declare pnpm with a version via the packageManager field (e.g. "pnpm@10.0.0") or devEngines.packageManager in package.json. pnpm/setup has no default version.',
    });
  }

  // Validate runtime and package manager compatibility
  if (
    runtimeDetection.runtime === "bun" &&
    pmDetection?.packageManager !== "bun" &&
    pmDetection !== null
  ) {
    logger.warn(
      `Runtime is Bun but package manager is ${pmDetection.packageManager}. Bun will be used as runtime only.`,
    );
  }

  if (pmDetection?.warning) {
    logger.warn(pmDetection.warning);
  }

  const pagesEnv = readPagesEnv(env);

  if (phase === "detect") {
    const needsInstall = pmDetection
      ? inputs.installCommand.toLowerCase() !== "auto" ||
        hasProjectDependencies(context) ||
        Boolean(pmDetection.lockfilePath)
      : false;

    const setupPlan = resolveRuntimeSetupPlan(
      runtimeDetection,
      pmDetection?.packageManager ?? null,
    );
    const needsNode = setupPlan.setupNode;

    const cacheOutputs: Record<string, string> = {};
    if (needsInstall && pmDetection && pmDetection.lockfilePath) {
      // Cache key should reflect the runtime that actually runs package-manager/build commands.
      const cacheRuntimeVersion =
        runtimeDetection.runtime === "node"
          ? (runtimeDetection.version ?? process.versions.node)
          : (runtimeDetection.version ?? "bun");
      const keys = buildCacheKeys(
        pmDetection.packageManager,
        pmDetection.lockfilePath,
        cacheRuntimeVersion,
      );
      cacheOutputs["cache-key"] = keys.key;
      cacheOutputs["cache-restore-keys"] = keys.restoreKeys.join("\n");
    }

    const nodeVersionForSetup = needsNode
      ? runtimeDetection.runtime === "node"
        ? (runtimeDetection.version ?? "lts/*")
        : inputs.nodeVersion && inputs.nodeVersion !== "auto"
          ? inputs.nodeVersion
          : "lts/*"
      : "";

    setOutputs(
      {
        runtime: runtimeDetection.runtime,
        "runtime-version": runtimeDetection.version ?? "",
        // Only expose a Node version when Node is actually going to be set up/used.
        "node-version": nodeVersionForSetup,
        "bun-version": runtimeDetection.runtime === "bun" ? (runtimeDetection.version ?? "") : "",
        "package-manager": pmDetection?.packageManager ?? "",
        "package-manager-version": pmDetection?.version ?? "",
        "should-cache": needsInstall && pmDetection ? "true" : "false",
        "working-directory": context.relativeWorkingDirectory,
        "needs-node": needsNode ? "true" : "false",
        ...cacheOutputs,
      },
      env,
    );
    logger.info(
      `Detected: runtime="${runtimeDetection.runtime}@${runtimeDetection.version ?? "default"}", package-manager="${pmDetection?.packageManager ?? "none"}", working-directory="${context.relativeWorkingDirectory}"`,
    );
    return;
  }

  // "build" phase
  exportPagesEnv(pagesEnv, env);

  if (pmDetection) {
    const shouldInstall =
      inputs.installCommand.toLowerCase() !== "auto" || hasProjectDependencies(context);
    if (shouldInstall) {
      const installPlan = resolveInstallPlan(context, pmDetection, inputs.installCommand);
      await runInstall(installPlan, logger, env);
    }
  }

  const buildPlan = resolveBuildPlan(
    context,
    pmDetection?.packageManager ?? null,
    inputs.buildCommand,
    inputs.outputDir,
  );
  await runBuild(buildPlan, logger, env);

  const expectedOutputDir = resolveExpectedOutputDir(inputs.outputDir, buildPlan);
  const validation = validateOutputDirectory(context, expectedOutputDir);

  for (const warning of validation.warnings) {
    logger.warn(warning);
  }

  logger.info(
    `Validated static output "${validation.relativeToWorkspace}" (${validation.fileCount} files).`,
  );

  const setupPlan = resolveRuntimeSetupPlan(runtimeDetection, pmDetection?.packageManager ?? null);
  const nodeVersionOutput = setupPlan.setupNode
    ? runtimeDetection.runtime === "node"
      ? (runtimeDetection.version ?? process.versions.node)
      : process.versions.node
    : "";

  const outputs: ActionOutputs = {
    "output-dir": validation.relativeToWorkspace,
    "package-manager": pmDetection?.packageManager ?? "",
    "node-version": nodeVersionOutput,
    runtime: runtimeDetection.runtime,
    "runtime-version": runtimeDetection.version ?? "",
  };

  setOutputs(outputs as unknown as Record<string, string>, env);
}

const isDirectExecution = (() => {
  const entry = process.argv[1];
  if (!entry) {
    return false;
  }
  return resolve(entry) === fileURLToPath(import.meta.url);
})();

if (isDirectExecution) {
  main().catch((error: unknown) => {
    const logger = createLogger(process.env);
    if (isPagesError(error)) {
      logger.error(error.format());
    } else if (error instanceof Error) {
      logger.error(`Unexpected error: ${error.message}`);
    } else {
      logger.error("Unexpected non-error failure.");
    }
    process.exitCode = 1;
  });
}
