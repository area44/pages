import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { minVersion } from "semver";
import type { ProjectContext, RuntimeDetectionResult, RuntimeInput } from "../types/index.js";
import { PagesError } from "../core/errors.js";

const DEFAULT_NODE_VERSION = "lts/*";
const MIN_NODE_MAJOR = 26;
const MIN_BUN_MAJOR = 1;

function parseVersion(version: string): { major: number; minor: number; patch: number } | null {
  if (version === "lts/*" || version === "lts") {
    return null;
  }
  const match = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(version.trim());
  if (!match) {
    return null;
  }
  return {
    major: Number.parseInt(match[1]!, 10),
    minor: match[2] ? Number.parseInt(match[2], 10) : 0,
    patch: match[3] ? Number.parseInt(match[3], 10) : 0,
  };
}

function validateNodeVersion(version: string, configFile: string | null): void {
  if (version === "lts/*" || version === "lts") {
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

function extractEngineVersion(range: string): string | null {
  const trimmed = range.trim();
  // Exact version: "26", "26.0", "26.0.0" — preserve the original string.
  if (/^\d+(?:\.\d+){0,2}$/.test(trimmed)) {
    return trimmed;
  }
  // Range: extract minimum version via semver.minVersion (e.g. ">=26", "^26", ">=26 <27").
  // minVersion returns null for ranges without a floor (e.g. ">26").
  const min = minVersion(trimmed);
  if (min) {
    return min.version;
  }
  return null;
}

export function detectRuntime(
  context: ProjectContext,
  explicitRuntime: RuntimeInput = "auto",
  explicitNodeVersion: string | null = null,
): RuntimeDetectionResult {
  // 1. Explicit runtime input takes precedence.
  if (explicitRuntime !== "auto") {
    if (explicitRuntime === "bun") {
      // node-version input is for Node.js only; never use it as Bun version.
      return { runtime: "bun", version: null, source: "explicit", configFile: null };
    }
    // node
    const version = explicitNodeVersion ?? DEFAULT_NODE_VERSION;
    validateNodeVersion(version, null);
    return { runtime: "node", version, source: "explicit", configFile: null };
  }

  // 2. Explicit node-version input (when runtime is auto).
  if (explicitNodeVersion && explicitNodeVersion !== "auto") {
    validateNodeVersion(explicitNodeVersion, "node-version input");
    return { runtime: "node", version: explicitNodeVersion, source: "explicit", configFile: null };
  }

  // 3. devEngines.runtime in package.json (project or workspace root).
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

  // 4. Collect all runtime config sources and check for conflicts.
  const projectDir = context.projectDir;
  const workspaceRoot = context.workspaceRoot;
  const isMono = context.isMonorepoPackage;

  const sources: Array<{ file: string; version: string }> = [];

  // .nvmrc
  const nvmrc = readNvmrc(projectDir) ?? (isMono ? readNvmrc(workspaceRoot) : null);
  if (nvmrc) {
    sources.push({ file: ".nvmrc", version: nvmrc });
  }

  // .node-version
  const nodeVersionFile =
    readNodeVersionFile(projectDir) ?? (isMono ? readNodeVersionFile(workspaceRoot) : null);
  if (nodeVersionFile) {
    sources.push({ file: ".node-version", version: nodeVersionFile });
  }

  // .tool-versions
  const toolVersions =
    readToolVersions(projectDir) ?? (isMono ? readToolVersions(workspaceRoot) : null);
  if (toolVersions) {
    sources.push({ file: ".tool-versions", version: toolVersions });
  }

  // volta.node
  const voltaNode =
    context.packageJson?.volta?.node ??
    (isMono ? context.workspaceRootPackageJson?.volta?.node : undefined);
  if (voltaNode) {
    sources.push({ file: "package.json (volta.node)", version: voltaNode });
  }

  // engines.node
  const enginesNodeRaw =
    context.packageJson?.engines?.node ??
    (isMono ? context.workspaceRootPackageJson?.engines?.node : undefined);
  if (enginesNodeRaw) {
    const extracted = extractEngineVersion(enginesNodeRaw);
    if (extracted) {
      sources.push({ file: "package.json (engines.node)", version: extracted });
    }
  }

  // Check for conflicts (different major versions).
  if (sources.length > 1) {
    const majors = sources.map((s) => parseVersion(s.version)?.major);
    const uniqueMajors = [...new Set(majors.filter((m) => m !== undefined))];
    if (uniqueMajors.length > 1) {
      const details = sources.map((s) => `${s.file}: ${s.version}`).join(", ");
      throw new PagesError({
        code: "RUNTIME_VERSION_CONFLICT",
        stage: "runtime",
        message: `Conflicting runtime versions detected: ${details}.`,
        remediation:
          "Align runtime version declarations across .nvmrc, .node-version, .tool-versions, volta.node, and engines.node, or set the node-version input explicitly.",
      });
    }
  }

  // 5. Use the first available source (priority order: .nvmrc > .node-version > .tool-versions > volta > engines).
  if (sources.length > 0) {
    const primary = sources[0]!;
    validateNodeVersion(primary.version, primary.file);
    const sourceMap: Record<string, RuntimeDetectionResult["source"]> = {
      ".nvmrc": "nvmrc",
      ".node-version": "node-version",
      ".tool-versions": "tool-versions",
      "package.json (volta.node)": "volta",
      "package.json (engines.node)": "engines",
    };
    return {
      runtime: "node",
      version: primary.version,
      source: sourceMap[primary.file] ?? "nvmrc",
      configFile: primary.file,
    };
  }

  // 6. Default fallback - Node.js LTS
  return { runtime: "node", version: DEFAULT_NODE_VERSION, source: "default", configFile: null };
}

export function resolveRuntimeVersion(detection: RuntimeDetectionResult): string | null {
  return detection.version;
}
