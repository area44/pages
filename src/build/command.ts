import type { BuildPlan, PackageManager, ProjectContext } from "@/src/types/index.js";
import { PagesError } from "@/src/core/errors.js";
import type { Logger } from "@/src/core/logger.js";
import { runCommandOrThrow } from "@/src/core/process.js";
import { createCustomMatch } from "@/src/adapters/custom.js";
import { detectPrimaryFramework } from "@/src/detection/framework.js";

function buildScriptInvocation(
  pm: PackageManager,
  scriptName: string,
): { executable: string; args: string[]; display: string } {
  switch (pm) {
    case "pnpm":
      return { executable: "pnpm", args: ["run", scriptName], display: `pnpm run ${scriptName}` };
    case "npm":
      return { executable: "npm", args: ["run", scriptName], display: `npm run ${scriptName}` };
    case "yarn":
      return { executable: "yarn", args: ["run", scriptName], display: `yarn run ${scriptName}` };
    case "bun":
      return { executable: "bun", args: ["run", scriptName], display: `bun run ${scriptName}` };
  }
  throw new PagesError({
    code: "INTERNAL_COMMAND_SPEC",
    stage: "build-resolution",
    message: `Unknown package manager "${pm}".`,
  });
}

function buildExecInvocation(
  pm: PackageManager,
  commandLine: string,
): { executable: string; args: string[]; display: string } {
  const parts = commandLine.trim().split(/\s+/);
  switch (pm) {
    case "pnpm":
      return {
        executable: "pnpm",
        args: ["exec", ...parts],
        display: `pnpm exec ${parts.join(" ")}`,
      };
    case "npm":
      return {
        executable: "npm",
        args: ["exec", "--", ...parts],
        display: `npm exec -- ${parts.join(" ")}`,
      };
    case "yarn":
      return {
        executable: "yarn",
        args: parts,
        display: `yarn ${parts.join(" ")}`,
      };
    case "bun":
      return {
        executable: "bunx",
        args: parts,
        display: `bunx ${parts.join(" ")}`,
      };
  }
  throw new PagesError({
    code: "INTERNAL_COMMAND_SPEC",
    stage: "build-resolution",
    message: `Unknown package manager "${pm}".`,
  });
}

function throwIfUnsupportedFramework(
  framework: import("@/src/types/index.js").FrameworkMatch | null,
): void {
  if (!framework || framework.supported) {
    return;
  }
  throw new PagesError({
    code: "UNSUPPORTED_FRAMEWORK_MODE",
    stage: "build-resolution",
    message: framework.unsupportedReason ?? framework.reason,
    ...(framework.remediation !== undefined ? { remediation: framework.remediation } : {}),
  });
}

export function resolveBuildPlan(
  context: ProjectContext,
  packageManager: PackageManager | null,
  buildCommandInput: string,
  outputDirInput: string,
): BuildPlan {
  const normalizedCommand = buildCommandInput.trim();
  const detectedFramework = detectPrimaryFramework(context);

  // 1. Explicit build-command always wins.
  if (normalizedCommand.toLowerCase() !== "auto") {
    const customMatch =
      detectedFramework && detectedFramework.supported
        ? detectedFramework
        : createCustomMatch("Using explicit build-command.");
    return {
      source: "explicit",
      framework: customMatch.id,
      requiresExecution: true,
      displayCommand: normalizedCommand,
      shellCommand: normalizedCommand,
      cwd: context.projectDir,
      defaultOutputDir:
        detectedFramework && detectedFramework.supported
          ? detectedFramework.defaultOutputDir
          : null,
      notes: [
        "Running explicit build-command in shell. Custom commands execute workflow/repository-supplied shell code.",
      ],
    };
  }

  // Reject clearly unsupported SSR modes before running package.json build scripts or adapter defaults.
  if (detectedFramework && !detectedFramework.supported && detectedFramework.id !== "static") {
    throwIfUnsupportedFramework(detectedFramework);
  }

  // 2. package.json scripts.build
  const buildScript = context.packageJson?.scripts?.build;
  if (typeof buildScript === "string" && buildScript.trim() !== "") {
    if (!packageManager) {
      throw new PagesError({
        code: "PACKAGE_MANAGER_REQUIRED",
        stage: "build-resolution",
        message: "A package manager is required to run package.json scripts.build.",
        remediation:
          "Commit a lockfile, declare packageManager in package.json, or set package-manager explicitly.",
      });
    }
    const invocation = buildScriptInvocation(packageManager, "build");
    return {
      source: "package-script",
      framework: detectedFramework?.supported ? detectedFramework.id : "custom",
      requiresExecution: true,
      displayCommand: invocation.display,
      executable: invocation.executable,
      args: invocation.args,
      cwd: context.projectDir,
      defaultOutputDir:
        detectedFramework && detectedFramework.supported
          ? detectedFramework.defaultOutputDir
          : null,
      notes: detectedFramework?.supported
        ? [`Detected ${detectedFramework.id}; using package.json scripts.build.`]
        : ["Using package.json scripts.build."],
    };
  }

  // 3. Supported framework adapter with a documented default build command.
  if (detectedFramework && detectedFramework.supported && detectedFramework.defaultBuildCommand) {
    if (!packageManager) {
      throw new PagesError({
        code: "PACKAGE_MANAGER_REQUIRED",
        stage: "build-resolution",
        message: `A package manager is required to run default ${detectedFramework.id} build command.`,
        remediation:
          "Commit a lockfile, declare packageManager in package.json, or set package-manager explicitly.",
      });
    }
    const invocation = buildExecInvocation(packageManager, detectedFramework.defaultBuildCommand);
    return {
      source: "framework-adapter",
      framework: detectedFramework.id,
      requiresExecution: true,
      displayCommand: invocation.display,
      executable: invocation.executable,
      args: invocation.args,
      cwd: context.projectDir,
      defaultOutputDir: detectedFramework.defaultOutputDir,
      notes: [detectedFramework.reason],
    };
  }

  // 4. Plain static project with no build step (only when static dir is unambiguously identified).
  if (detectedFramework?.id === "static") {
    if (detectedFramework.supported && detectedFramework.defaultOutputDir) {
      return {
        source: "static-no-build",
        framework: "static",
        requiresExecution: false,
        displayCommand: "(no build step - plain static site)",
        cwd: context.projectDir,
        defaultOutputDir: detectedFramework.defaultOutputDir,
        notes: [detectedFramework.reason],
      };
    }
    if (outputDirInput.trim().toLowerCase() !== "auto") {
      return {
        source: "static-no-build",
        framework: "static",
        requiresExecution: false,
        displayCommand: "(no build step - explicit static output-dir)",
        cwd: context.projectDir,
        defaultOutputDir: null,
        notes: ["Using explicit output-dir for plain static site with no build script."],
      };
    }
    throwIfUnsupportedFramework(detectedFramework);
  }

  // Plain static project with explicit output-dir and no package.json/build script.
  if (!context.packageJson && outputDirInput.trim().toLowerCase() !== "auto") {
    return {
      source: "static-no-build",
      framework: "static",
      requiresExecution: false,
      displayCommand: "(no build step - explicit static output-dir)",
      cwd: context.projectDir,
      defaultOutputDir: null,
      notes: ["No package.json or build-command found; validating explicit output-dir directly."],
    };
  }

  // 5. Otherwise fail clearly — never guess.
  throw new PagesError({
    code: "BUILD_STRATEGY_NOT_FOUND",
    stage: "build-resolution",
    message:
      "Could not determine how to build this project. No build-command, package.json scripts.build, supported framework adapter, or unambiguous static directory was found.",
    remediation:
      "Set build-command and/or output-dir explicitly in your workflow, or add a scripts.build entry to package.json.",
  });
}

export async function runBuild(
  plan: BuildPlan,
  logger: Logger,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  logger.group(`Building site (${plan.source})`);
  try {
    for (const note of plan.notes) {
      logger.info(note);
    }
    if (!plan.requiresExecution) {
      logger.info("Skipping build execution for static site.");
      return;
    }

    logger.info(`Running: ${plan.displayCommand}`);
    await runCommandOrThrow({
      cwd: plan.cwd,
      env,
      stage: "build",
      displayCommand: plan.displayCommand,
      ...(plan.executable !== undefined ? { executable: plan.executable } : {}),
      ...(plan.args !== undefined ? { args: plan.args } : {}),
      ...(plan.shellCommand !== undefined ? { shellCommand: plan.shellCommand } : {}),
    });
  } finally {
    logger.endGroup();
  }
}
