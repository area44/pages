import type {
  ActionInputs,
  ActionPhase,
  PackageManagerInput,
  RuntimeInput,
} from "@/src/types/index.js";
import { PagesError } from "@/src/core/errors.js";

const VALID_PACKAGE_MANAGERS = new Set<PackageManagerInput>(["auto", "pnpm", "npm", "yarn", "bun"]);
const VALID_RUNTIMES = new Set<RuntimeInput>(["auto", "node", "bun"]);
const VALID_PHASES = new Set<ActionPhase>(["detect", "build"]);

function readRawInput(env: NodeJS.ProcessEnv, name: string): string {
  const key = `INPUT_${name.toUpperCase().replaceAll("-", "_")}`;
  const value = env[key];
  return value === undefined ? "" : value.trim();
}

function rejectControlCharacters(value: string, field: string): void {
  if (value.includes("\0") || value.includes("\r") || value.includes("\n")) {
    throw new PagesError({
      code: "INVALID_INPUT",
      stage: "inputs",
      message: `Input "${field}" contains forbidden control characters (null byte or newline).`,
      remediation: `Provide a single-line value without null bytes for "${field}".`,
    });
  }
}

export function parsePhase(env: NodeJS.ProcessEnv = process.env): ActionPhase {
  const raw = (env.ACTION_PHASE ?? "build").trim();
  if (raw === "") {
    return "build";
  }
  if (!VALID_PHASES.has(raw as ActionPhase)) {
    throw new PagesError({
      code: "INVALID_PHASE",
      stage: "inputs",
      message: `Unsupported ACTION_PHASE "${raw}".`,
      remediation: `Use one of: ${[...VALID_PHASES].join(", ")}.`,
    });
  }
  return raw as ActionPhase;
}

export function parseInputs(env: NodeJS.ProcessEnv = process.env): ActionInputs {
  const nodeVersionRaw = readRawInput(env, "node-version");
  const nodeVersion = nodeVersionRaw === "" || nodeVersionRaw === "auto" ? null : nodeVersionRaw;
  const runtimeRaw = (readRawInput(env, "runtime") || "auto").toLowerCase();
  const packageManagerRaw = (readRawInput(env, "package-manager") || "auto").toLowerCase();
  const installCommand = readRawInput(env, "install-command") || "auto";
  const buildCommand = readRawInput(env, "build-command") || "auto";
  const outputDir = readRawInput(env, "output-dir") || "auto";
  const workingDirectory = readRawInput(env, "working-directory") || ".";
  const cacheRaw = (readRawInput(env, "cache") || "true").toLowerCase();

  rejectControlCharacters(nodeVersionRaw ?? "", "node-version");
  rejectControlCharacters(runtimeRaw, "runtime");
  rejectControlCharacters(packageManagerRaw, "package-manager");
  rejectControlCharacters(installCommand, "install-command");
  rejectControlCharacters(buildCommand, "build-command");
  rejectControlCharacters(outputDir, "output-dir");
  rejectControlCharacters(workingDirectory, "working-directory");
  rejectControlCharacters(cacheRaw, "cache");

  if (!VALID_PACKAGE_MANAGERS.has(packageManagerRaw as PackageManagerInput)) {
    throw new PagesError({
      code: "INVALID_PACKAGE_MANAGER",
      stage: "inputs",
      message: `Invalid package-manager input "${packageManagerRaw}".`,
      remediation: "Set package-manager to one of: auto, pnpm, npm, yarn, bun.",
    });
  }

  if (!VALID_RUNTIMES.has(runtimeRaw as RuntimeInput)) {
    throw new PagesError({
      code: "INVALID_RUNTIME",
      stage: "inputs",
      message: `Invalid runtime input "${runtimeRaw}".`,
      remediation: "Set runtime to one of: auto, node, bun.",
    });
  }

  let cache: boolean;
  if (cacheRaw === "true") {
    cache = true;
  } else if (cacheRaw === "false") {
    cache = false;
  } else {
    throw new PagesError({
      code: "INVALID_CACHE",
      stage: "inputs",
      message: `Invalid cache input "${cacheRaw}".`,
      remediation: 'Set cache to "true" or "false".',
    });
  }

  return {
    nodeVersion,
    runtime: runtimeRaw as RuntimeInput,
    packageManager: packageManagerRaw as PackageManagerInput,
    installCommand,
    buildCommand,
    outputDir,
    workingDirectory,
    cache,
  };
}
