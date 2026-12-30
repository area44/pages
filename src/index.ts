import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ActionOutputs, PackageManagerDetectionResult } from "./types/index.js";
import { isPagesError } from "./core/errors.js";
import { parseInputs, parsePhase } from "./core/inputs.js";
import { createLogger } from "./core/logger.js";
import { setOutputs } from "./core/outputs.js";
import { readPagesEnv, exportPagesEnv } from "./core/env.js";
import { resolveProjectContext } from "./project/context.js";
import { detectPackageManager, hasProjectDependencies } from "./detection/package-manager.js";
import { resolveBuildPlan, runBuild } from "./detection/build.js";
import { resolveInstallPlan } from "./install/commands.js";
import { runInstall } from "./install/installer.js";
import { createCachePlan, resolvePackageManagerCachePath } from "./pages/cache.js";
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
  const pmDetection = tryDetectPackageManager(inputs, context);

  if (pmDetection?.warning) {
    logger.warn(pmDetection.warning);
  }

  const pagesEnv = readPagesEnv(env);

  if (phase === "detect") {
    const cachePlan = createCachePlan(inputs.cache, pmDetection);
    const buildCommand =
      inputs.buildCommand.toLowerCase() !== "auto"
        ? inputs.buildCommand
        : "(resolved at build time)";
    const outputDir =
      inputs.outputDir.toLowerCase() !== "auto" ? inputs.outputDir : "(resolved at build time)";

    setOutputs(
      {
        "package-manager": pmDetection?.packageManager ?? "",
        "package-manager-version": pmDetection?.version ?? "",
        "build-command": buildCommand,
        "output-dir": outputDir,
        "should-cache": cachePlan.shouldCache ? "true" : "false",
        "working-directory": context.relativeWorkingDirectory,
        "node-version": process.versions.node,
      },
      env,
    );
    logger.info(
      `Detected: working-directory="${context.relativeWorkingDirectory}", package-manager="${pmDetection?.packageManager ?? "none"}", node="${process.versions.node}"`,
    );
    return;
  }

  if (phase === "cache-path") {
    const cachePlan = createCachePlan(inputs.cache, pmDetection);
    if (!cachePlan.shouldCache || !pmDetection) {
      logger.info(cachePlan.reason);
      setOutputs({ "cache-path": "", "cache-key": "", "cache-restore-keys": "" }, env);
      return;
    }
    const cachePath = await resolvePackageManagerCachePath(context, pmDetection, env);
    if (!cachePath) {
      logger.warn(
        `Could not resolve cache directory for ${pmDetection.packageManager}; continuing without cache.`,
      );
      setOutputs({ "cache-path": "", "cache-key": "", "cache-restore-keys": "" }, env);
      return;
    }
    logger.info(`Cache enabled for ${pmDetection.packageManager} store: ${cachePath}`);
    setOutputs(
      {
        "cache-path": cachePath,
        "cache-key": cachePlan.key,
        "cache-restore-keys": cachePlan.restoreKeys.join("\n"),
      },
      env,
    );
    return;
  }

  // "build" phase: validate environment, install, build, validate output.
  exportPagesEnv(pagesEnv, env);

  const installIsAuto = inputs.installCommand.toLowerCase() === "auto";
  const preResolvedBuildPlan = installIsAuto
    ? resolveBuildPlan(
        context,
        pmDetection?.packageManager ?? null,
        inputs.buildCommand,
        inputs.outputDir,
      )
    : null;

  if (pmDetection) {
    const shouldInstall = !installIsAuto || hasProjectDependencies(context);
    if (shouldInstall) {
      const installPlan = resolveInstallPlan(context, pmDetection, inputs.installCommand);
      await runInstall(installPlan, logger, env);
    }
  }

  const buildPlan =
    preResolvedBuildPlan ??
    resolveBuildPlan(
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
    "node-version": process.versions.node,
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
