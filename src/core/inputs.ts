import type {
  ActionInputs,
  ActionPhase,
  PackageManagerInput,
  SiteTypeInput,
} from "../types/index.js";
import { PagesError } from "./errors.js";

const VALID_PACKAGE_MANAGERS = new Set<PackageManagerInput>(["auto", "pnpm", "npm", "yarn", "bun"]);
const VALID_SITE_TYPES = new Set<SiteTypeInput>(["auto", "project", "user"]);
const VALID_PHASES = new Set<ActionPhase>(["full", "prepare", "cache-path", "build"]);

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
  const raw = (env.ACTION_PHASE ?? "full").trim();
  if (raw === "") {
    return "full";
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
  const nodeVersion = readRawInput(env, "node-version") || "lts/*";
  const packageManagerRaw = (readRawInput(env, "package-manager") || "auto").toLowerCase();
  const installCommand = readRawInput(env, "install-command") || "auto";
  const buildCommand = readRawInput(env, "build-command") || "auto";
  const outputDir = readRawInput(env, "output-dir") || "auto";
  const workingDirectory = readRawInput(env, "working-directory") || ".";
  const cacheRaw = (readRawInput(env, "cache") || "true").toLowerCase();
  const siteTypeRaw = (readRawInput(env, "site-type") || "auto").toLowerCase();
  const basePath = readRawInput(env, "base-path") || "auto";

  rejectControlCharacters(nodeVersion, "node-version");
  rejectControlCharacters(packageManagerRaw, "package-manager");
  rejectControlCharacters(installCommand, "install-command");
  rejectControlCharacters(buildCommand, "build-command");
  rejectControlCharacters(outputDir, "output-dir");
  rejectControlCharacters(workingDirectory, "working-directory");
  rejectControlCharacters(cacheRaw, "cache");
  rejectControlCharacters(siteTypeRaw, "site-type");
  rejectControlCharacters(basePath, "base-path");

  if (!VALID_PACKAGE_MANAGERS.has(packageManagerRaw as PackageManagerInput)) {
    throw new PagesError({
      code: "INVALID_PACKAGE_MANAGER",
      stage: "inputs",
      message: `Invalid package-manager input "${packageManagerRaw}".`,
      remediation: "Set package-manager to one of: auto, pnpm, npm, yarn, bun.",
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

  if (!VALID_SITE_TYPES.has(siteTypeRaw as SiteTypeInput)) {
    throw new PagesError({
      code: "INVALID_SITE_TYPE",
      stage: "inputs",
      message: `Invalid site-type input "${siteTypeRaw}".`,
      remediation: "Set site-type to one of: auto, project, user.",
    });
  }

  if (basePath.toLowerCase() !== "auto") {
    if (!basePath.startsWith("/")) {
      throw new PagesError({
        code: "INVALID_BASE_PATH",
        stage: "inputs",
        message: `Invalid base-path "${basePath}". Explicit base paths must start with "/".`,
        remediation: 'Use "auto" or a path starting with "/", such as "/" or "/repo/".',
      });
    }
    if (basePath.includes("..") || basePath.includes("://") || basePath.includes("\\")) {
      throw new PagesError({
        code: "INVALID_BASE_PATH",
        stage: "inputs",
        message: `Invalid base-path "${basePath}". Base path must not contain "..", backslashes, or a URL scheme.`,
        remediation: 'Provide a clean URL path prefix such as "/" or "/my-repo/".',
      });
    }
  }

  return {
    nodeVersion,
    packageManager: packageManagerRaw as PackageManagerInput,
    installCommand,
    buildCommand,
    outputDir,
    workingDirectory,
    cache,
    siteType: siteTypeRaw as SiteTypeInput,
    basePath,
  };
}
