import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ProjectContext, RuntimeDetectionResult, RuntimeInput } from "@/src/types/index.js";
import { PagesError } from "@/src/core/errors.js";

const DEFAULT_NODE_VERSION = "lts/*";
const MIN_NODE_MAJOR = 26;
const MIN_BUN_MAJOR = 1;

// LTS selectors (e.g. "lts/*", "lts/hydrogen") are always acceptable: no
// numeric major floor can be applied to them.
const LTS_SELECTOR = /^lts(?:\/.*)?$/i;

function isLtsSelector(version: string): boolean {
  return LTS_SELECTOR.test(version.trim());
}

function parseVersion(version: string): { major: number; minor: number; patch: number } | null {
  const match = /^v?(\d+)(?:\.(\d+)(?:\.(\d+))?)?$/.exec(version.trim());
  if (!match) {
    return null;
  }
  return {
    major: Number.parseInt(match[1]!, 10),
    minor: Number.parseInt(match[2] ?? "0", 10),
    patch: Number.parseInt(match[3] ?? "0", 10),
  };
}

function validateNodeVersion(version: string, configFile: string | null): void {
  if (isLtsSelector(version)) {
    return;
  }
  const parsed = parseVersion(version);
  if (!parsed) {
    throw new PagesError({
      code: "INVALID_NODE_VERSION",
      stage: "runtime",
      message: `Invalid Node.js version "${version}"${configFile ? ` in ${configFile}` : ""}.`,
      remediation: "Specify a valid Node.js version (e.g. 26, 26.0.0, or lts/*).",
    });
  }
  if (parsed.major < MIN_NODE_MAJOR) {
    throw new PagesError({
      code: "NODE_VERSION_TOO_OLD",
      stage: "runtime",
      message: `Node.js version "${version}"${configFile ? ` in ${configFile}` : ""} is too old. area44/pages requires Node.js ${MIN_NODE_MAJOR} or newer.`,
      remediation: `Update the Node.js version to ${MIN_NODE_MAJOR} or newer.`,
    });
  }
}

function validateBunVersion(version: string, configFile: string | null): void {
  const parsed = parseVersion(version);
  if (!parsed) {
    throw new PagesError({
      code: "INVALID_BUN_VERSION",
      stage: "runtime",
      message: `Invalid Bun version "${version}"${configFile ? ` in ${configFile}` : ""}.`,
      remediation: "Specify a valid Bun version (e.g. 1, 1.0.0).",
    });
  }
  if (parsed.major < MIN_BUN_MAJOR) {
    throw new PagesError({
      code: "BUN_VERSION_TOO_OLD",
      stage: "runtime",
      message: `Bun version "${version}"${configFile ? ` in ${configFile}` : ""} is too old. area44/pages requires Bun ${MIN_BUN_MAJOR} or newer.`,
      remediation: `Update the Bun version to ${MIN_BUN_MAJOR} or newer.`,
    });
  }
}

function readNvmrc(projectDir: string): string | null {
  const path = join(projectDir, ".nvmrc");
  if (!existsSync(path)) {
    return null;
  }
  try {
    const content = readFileSync(path, "utf8").trim();
    return content.length > 0 ? content : null;
  } catch {
    return null;
  }
}

function readNodeVersionFile(projectDir: string): string | null {
  const path = join(projectDir, ".node-version");
  if (!existsSync(path)) {
    return null;
  }
  try {
    const content = readFileSync(path, "utf8").trim();
    return content.length > 0 ? content : null;
  } catch {
    return null;
  }
}

function readToolVersions(projectDir: string): string | null {
  const path = join(projectDir, ".tool-versions");
  if (!existsSync(path)) {
    return null;
  }
  try {
    const content = readFileSync(path, "utf8");
    const nodeLine = content.split(/\r?\n/).find((line) => line.trim().startsWith("nodejs "));
    if (!nodeLine) {
      return null;
    }
    const version = nodeLine.trim().split(/\s+/)[1];
    return version || null;
  } catch {
    return null;
  }
}

export function detectRuntime(
  context: ProjectContext,
  explicitRuntime: RuntimeInput = "auto",
  explicitNodeVersion: string | null = null,
): RuntimeDetectionResult {
  // 1. Explicit runtime input takes precedence over project configuration.
  if (explicitRuntime !== "auto") {
    if (explicitRuntime === "bun") {
      const version = explicitNodeVersion ?? null;
      if (version) {
        validateBunVersion(version, null);
      }
      return { runtime: "bun", version, source: "explicit", configFile: null };
    }
    // node
    const version = explicitNodeVersion ?? DEFAULT_NODE_VERSION;
    validateNodeVersion(version, null);
    return { runtime: "node", version, source: "explicit", configFile: null };
  }

  // 2. devEngines.runtime in package.json (project or workspace root).
  const projectDevEngines = context.packageJson?.devEngines?.runtime;
  const rootDevEngines = context.isMonorepoPackage
    ? context.workspaceRootPackageJson?.devEngines?.runtime
    : undefined;
  const devEnginesRuntime = projectDevEngines ?? rootDevEngines;
  const devEnginesName =
    typeof devEnginesRuntime === "string" ? devEnginesRuntime : devEnginesRuntime?.name;
  const devEnginesVersion =
    typeof devEnginesRuntime === "string" ? null : (devEnginesRuntime?.version ?? null);
  if (devEnginesName === "bun" || devEnginesName === "node") {
    const runtime = devEnginesName === "bun" ? "bun" : "node";
    const version = devEnginesVersion;
    if (version) {
      if (runtime === "bun") {
        validateBunVersion(version, "package.json");
      } else {
        validateNodeVersion(version, "package.json");
      }
    }
    return { runtime, version, source: "devEngines", configFile: "package.json" };
  }

  // 3. .nvmrc
  const nvmrc = readNvmrc(context.projectDir);
  if (nvmrc) {
    validateNodeVersion(nvmrc, ".nvmrc");
    return { runtime: "node", version: nvmrc, source: "nvmrc", configFile: ".nvmrc" };
  }

  // 4. .node-version
  const nodeVersionFile = readNodeVersionFile(context.projectDir);
  if (nodeVersionFile) {
    validateNodeVersion(nodeVersionFile, ".node-version");
    return {
      runtime: "node",
      version: nodeVersionFile,
      source: "node-version",
      configFile: ".node-version",
    };
  }

  // 5. .tool-versions
  const toolVersions = readToolVersions(context.projectDir);
  if (toolVersions) {
    validateNodeVersion(toolVersions, ".tool-versions");
    return {
      runtime: "node",
      version: toolVersions,
      source: "tool-versions",
      configFile: ".tool-versions",
    };
  }

  // 6. volta.node in package.json
  const voltaNode = context.packageJson?.volta?.node;
  if (voltaNode) {
    validateNodeVersion(voltaNode, "package.json (volta.node)");
    return { runtime: "node", version: voltaNode, source: "volta", configFile: "package.json" };
  }

  // 7. engines.node in package.json
  const enginesNode = context.packageJson?.engines?.node;
  if (enginesNode) {
    const exactMatch = /^(\d+(?:\.\d+)?(?:\.\d+)?)$/.exec(enginesNode.trim());
    if (exactMatch) {
      validateNodeVersion(exactMatch[1]!, "package.json (engines.node)");
      return {
        runtime: "node",
        version: exactMatch[1]!,
        source: "engines",
        configFile: "package.json",
      };
    }
    throw new PagesError({
      code: "RUNTIME_VERSION_AMBIGUOUS",
      stage: "runtime",
      message: `engines.node declares a version range "${enginesNode}" in package.json. Cannot determine exact Node.js version.`,
      remediation:
        "Set the node-version input explicitly, or use an exact version in engines.node.",
    });
  }

  // 8. Default fallback - Node.js LTS
  return { runtime: "node", version: DEFAULT_NODE_VERSION, source: "default", configFile: null };
}

export function resolveRuntimeVersion(detection: RuntimeDetectionResult): string | null {
  return detection.version;
}
