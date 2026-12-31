import { spawn } from "node:child_process";
import type { Stage } from "@/src/types/index.js";
import { PagesError } from "@/src/core/errors.js";
import { redactSecrets } from "@/src/core/logger.js";

export interface RunCommandOptions {
  cwd: string;
  env?: NodeJS.ProcessEnv;
  stage: Stage;
  displayCommand: string;
  captureStdout?: boolean;
  executable?: string;
  args?: string[];
  shellCommand?: string;
}

export interface RunCommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

function buildSpawnArgs(options: RunCommandOptions): {
  command: string;
  args: string[];
  shell: boolean;
} {
  if (options.shellCommand !== undefined) {
    return {
      command: options.shellCommand,
      args: [],
      shell: true,
    };
  }
  if (options.executable !== undefined) {
    return {
      command: options.executable,
      args: options.args ?? [],
      shell: false,
    };
  }
  throw new PagesError({
    code: "INTERNAL_COMMAND_SPEC",
    stage: options.stage,
    message: "Process invocation requires either executable+args or shellCommand.",
  });
}

export function runCommand(options: RunCommandOptions): Promise<RunCommandResult> {
  const spec = buildSpawnArgs(options);
  const env = options.env ?? process.env;
  const safeDisplay = redactSecrets(options.displayCommand, env);

  return new Promise((resolvePromise, rejectPromise) => {
    let stdout = "";
    let stderr = "";

    const child = spawn(spec.command, spec.args, {
      cwd: options.cwd,
      env,
      shell: spec.shell,
      stdio: ["ignore", "pipe", "pipe"],
    });

    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      if (options.captureStdout) {
        stdout += chunk;
      } else {
        process.stdout.write(redactSecrets(chunk, env));
      }
    });

    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => {
      if (options.captureStdout) {
        stderr += chunk;
      } else {
        process.stderr.write(redactSecrets(chunk, env));
      }
    });

    child.on("error", (error) => {
      rejectPromise(
        new PagesError({
          code: "COMMAND_SPAWN_FAILED",
          stage: options.stage,
          message: `Failed to start command "${safeDisplay}": ${redactSecrets(error.message, env)}`,
          remediation: "Ensure the required runtime and package manager are installed on PATH.",
          cause: error,
        }),
      );
    });

    child.on("close", (code, signal) => {
      if (signal) {
        rejectPromise(
          new PagesError({
            code: "COMMAND_TERMINATED",
            stage: options.stage,
            message: `Command "${safeDisplay}" was terminated by signal ${signal}.`,
          }),
        );
        return;
      }

      const exitCode = code ?? 1;
      resolvePromise({
        exitCode,
        stdout: redactSecrets(stdout, env),
        stderr: redactSecrets(stderr, env),
      });
    });
  });
}

export async function runCommandOrThrow(options: RunCommandOptions): Promise<RunCommandResult> {
  const result = await runCommand(options);
  if (result.exitCode !== 0) {
    const safeDisplay = redactSecrets(options.displayCommand, options.env ?? process.env);
    throw new PagesError({
      code: "COMMAND_FAILED",
      stage: options.stage,
      message: `Command "${safeDisplay}" failed with exit code ${result.exitCode}.`,
      remediation:
        options.stage === "install"
          ? "Fix the dependency installation error or ensure the lockfile matches package.json. No fallback package manager was attempted."
          : "Fix the build error reported above. No alternative build command was attempted.",
    });
  }
  return result;
}
