import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ActionOutputs, PackageManagerDetectionResult } from "./types/index.js";
import { isPagesError } from "./core/errors.js";
import { parseInputs, parsePhase } from "./core/inputs.js";
import { createLogger } from "./core/logger.js";
import { exportEnv, setOutputs } from "./core/outputs.js";
import { resolveProjectContext } from "./project/context.js";
import { detectPackageManager, hasProjectDependencies } from "./detection/package-manager.js";
import { resolveBuildPlan, runBuild } from "./detection/build.js";
import { resolveInstallPlan } from "./install/commands.js";
import { runInstall } from "./install/installer.js";
import { buildBasePathEnv, resolveBasePath } from "./pages/base-path.js";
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

  const basePathResolution = resolveBasePath(inputs, context, env);
  if (basePathResolution.warning) {
    logger.warn(basePathResolution.warning);
  }

  const actualNodeVersion = process.versions.node;

  if (phase === "prepare") {
    const cachePlan = createCachePlan(inputs.cache, pmDetection, actualNodeVersion);
    // Validate install & build plans early in prepare? Wait: avoid failing before deps are installed
    // only for checks that need node_modules (none of our static checks need node_modules!).
    setOutputs(
      {
        "package-manager": pmDetection?.packageManager ?? "",
        "package-manager-version": pmDetection?.version ?? "",
        "lockfile-path": pmDetection?.lockfilePath ?? "",
        "should-cache": cachePlan.shouldCache ? "true" : "false",
        "workspace-root": context.workspaceRoot,
        "project-dir": context.projectDir,
        "node-version": actualNodeVersion,
        "base-path": basePathResolution.basePath ?? "",
      },
      env,
    );
    logger.info(
      `Prepared context: working-directory="${context.relativeWorkingDirectory}", package-manager="${pmDetection?.packageManager ?? "none"}", node="${actualNodeVersion}"`,
    );
    return;
  }

  if (phase === "cache-path") {
    const cachePlan = createCachePlan(inputs.cache, pmDetection, actualNodeVersion);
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

  // "build" or "full" phase: validate strategy -> install -> build -> validate -> outputs.
  const basePathEnv = buildBasePathEnv(basePathResolution);
  const childEnv: NodeJS.ProcessEnv = { ...env, ...basePathEnv };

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
      await runInstall(installPlan, logger, childEnv);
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
  await runBuild(buildPlan, logger, childEnv);

  const expectedOutputDir = resolveExpectedOutputDir(inputs.outputDir, buildPlan);
  const validation = validateOutputDirectory(context, expectedOutputDir);

  for (const warning of validation.warnings) {
    logger.warn(warning);
  }

  logger.info(
    `Validated static output "${validation.relativeToWorkspace}" (${validation.fileCount} files).`,
  );

  if (Object.keys(basePathEnv).length > 0) {
    exportEnv(basePathEnv, env);
  }

  const outputs: ActionOutputs = {
    "output-dir": validation.relativeToWorkspace,
    "package-manager": pmDetection?.packageManager ?? "",
    "node-version": actualNodeVersion,
    "base-path": basePathResolution.basePath ?? "",
  };

  setOutputs(
    {
      "output-dir": outputs["output-dir"],
      "package-manager": outputs["package-manager"],
      "node-version": outputs["node-version"],
      "base-path": outputs["base-path"],
    },
    env,
  );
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
