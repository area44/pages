import type { InstallPlan } from "@/src/types/index.js";
import type { Logger } from "@/src/core/logger.js";
import { runCommandOrThrow } from "@/src/core/process.js";

export async function runInstall(
  plan: InstallPlan,
  logger: Logger,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  logger.group(`Installing dependencies (${plan.packageManager})`);
  try {
    if (plan.mode === "custom") {
      logger.info(
        "Running custom install-command in shell. Custom commands execute repository/workflow-supplied shell code.",
      );
    } else {
      logger.info(`Running: ${plan.displayCommand}`);
    }

    await runCommandOrThrow({
      cwd: plan.cwd,
      env,
      stage: "install",
      displayCommand: plan.displayCommand,
      ...(plan.executable !== undefined ? { executable: plan.executable } : {}),
      ...(plan.args !== undefined ? { args: plan.args } : {}),
      ...(plan.shellCommand !== undefined ? { shellCommand: plan.shellCommand } : {}),
    });
  } finally {
    logger.endGroup();
  }
}
