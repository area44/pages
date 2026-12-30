import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ActionOutputs, PackageManagerDetectionResult } from "./types/index.js";
import { isPagesError } from "./core/errors.js";
import { parseInputs, parsePhase } from "./core/inputs.js";
import { createLogger } from "./core/logger.js";
import { setOutputs } from "./core/outputs.js";
import { readPagesEnv, exportPagesEnv } from "./core/env.js";
import { resolveProjectContext } from "./detection/project.js";
import { detectRuntime } from "./detection/runtime.js";
import { detectPackageManager, hasProjectDependencies } from "./detection/package-manager.js";
import { buildCacheKeys } from "./pages/cache.js";
import { resolveInstallPlan } from "./installation/dependencies.js";
import { runInstall } from "./install/installer.js";
import { resolveBuildPlan, runBuild } from "./build/command.js";
import { resolveExpectedOutputDir, validateOutputDirectory } from "./pages/output-validation.js";

function tryDetectPackageManager(
  inputs: ReturnType<typeof parseInputs>,
  context: ReturnType<typeof resolveProjectContext>,
): PackageManagerDetectionResult | null {
  const needsPm =
    hasProjectDependencies(context) ||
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

  const runtimeDetection = detectRuntime(context, inputs.nodeVersion);
  const pmDetection = tryDetectPackageManager(inputs, context);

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
      ? inputs.installCommand.toLowerCase() !== "auto" || hasProjectDependencies(context)
      : false;

    const cacheOutputs: Record<string, string> = {};
    if (needsInstall && pmDetection && pmDetection.lockfilePath) {
      const keys = buildCacheKeys(
        pmDetection.packageManager,
        pmDetection.lockfilePath,
        runtimeDetection.runtime === "node"
          ? (runtimeDetection.version ?? process.versions.node)
          : process.versions.node,
      );
      cacheOutputs["cache-key"] = keys.key;
      cacheOutputs["cache-restore-keys"] = keys.restoreKeys.join("\n");
    }

    setOutputs(
      {
        runtime: runtimeDetection.runtime,
        "runtime-version": runtimeDetection.version ?? "",
        "package-manager": pmDetection?.packageManager ?? "",
        "package-manager-version": pmDetection?.version ?? "",
        "should-cache": needsInstall && pmDetection ? "true" : "false",
        "working-directory": context.relativeWorkingDirectory,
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

  const outputs: ActionOutputs = {
    "output-dir": validation.relativeToWorkspace,
    "package-manager": pmDetection?.packageManager ?? "",
    "node-version":
      runtimeDetection.runtime === "node"
        ? (runtimeDetection.version ?? process.versions.node)
        : process.versions.node,
    runtime: runtimeDetection.runtime,
    "runtime-version": runtimeDetection.version ?? process.versions.node,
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
