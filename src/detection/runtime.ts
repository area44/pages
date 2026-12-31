import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ProjectContext, RuntimeDetectionResult, RuntimeInput } from "../types/index.js";
import { PagesError } from "../core/errors.js";

const DEFAULT_NODE_VERSION = "lts/*";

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
  // Exact version only: "26", "26.0", "26.0.0".
  if (/^\d+(?:\.\d+){0,2}$/.test(trimmed)) {
    return trimmed;
  }
  // Semver ranges are not supported; fall back to the default Node.js version.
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

  // 3. Collect all runtime config sources (including devEngines.runtime) for conflict detection.
  const projectDir = context.projectDir;
  const workspaceRoot = context.workspaceRoot;
  const isMono = context.isMonorepoPackage;
  const fallbackRoot = isMono ? (context.monorepoRoot ?? workspaceRoot) : workspaceRoot;

  const sources: Array<{ file: string; version: string | null; runtime: "node" | "bun" }> = [];

  // devEngines.runtime in package.json (project or workspace root).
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
    sources.push({
      file: "package.json (devEngines.runtime)",
      version: devEnginesVersion,
      runtime: devEnginesName,
    });
  }

  // .nvmrc
  const nvmrc = readNvmrc(projectDir) ?? (isMono ? readNvmrc(fallbackRoot) : null);
  if (nvmrc) {
    sources.push({ file: ".nvmrc", version: nvmrc, runtime: "node" });
  }

  // .node-version
  const nodeVersionFile =
    readNodeVersionFile(projectDir) ?? (isMono ? readNodeVersionFile(fallbackRoot) : null);
  if (nodeVersionFile) {
    sources.push({ file: ".node-version", version: nodeVersionFile, runtime: "node" });
  }

  // .tool-versions
  const toolVersions =
    readToolVersions(projectDir) ?? (isMono ? readToolVersions(fallbackRoot) : null);
  if (toolVersions) {
    sources.push({ file: ".tool-versions", version: toolVersions, runtime: "node" });
  }

  // volta.node
  const voltaNode =
    context.packageJson?.volta?.node ??
    (isMono ? context.workspaceRootPackageJson?.volta?.node : undefined);
  if (voltaNode) {
    sources.push({ file: "package.json (volta.node)", version: voltaNode, runtime: "node" });
  }

  // engines.node
  const enginesNodeRaw =
    context.packageJson?.engines?.node ??
    (isMono ? context.workspaceRootPackageJson?.engines?.node : undefined);
  if (enginesNodeRaw) {
    const extracted = extractEngineVersion(enginesNodeRaw);
    if (extracted) {
      sources.push({ file: "package.json (engines.node)", version: extracted, runtime: "node" });
    }
  }

  // Check for conflicts across all sources.
  // Runtime type conflicts (node vs bun) are checked across ALL sources,
  // including those without an explicit version (e.g. devEngines.runtime = "bun").
  if (sources.length > 1) {
    const runtimes = [...new Set(sources.map((s) => s.runtime))];
    if (runtimes.length > 1) {
      const details = sources
        .map((s) => `${s.file}: ${s.runtime}${s.version ? `@${s.version}` : ""}`)
        .join(", ");
      throw new PagesError({
        code: "RUNTIME_CONFLICT",
        stage: "runtime",
        message: `Conflicting runtime types detected: ${details}.`,
        remediation:
          "Align runtime declarations across .nvmrc, .node-version, .tool-versions, volta.node, engines.node, and devEngines.runtime, or set the runtime input explicitly.",
      });
    }
  }

  // Major version conflicts are only meaningful among sources that declare a comparable version.
  // LTS selectors like lts/* are valid but non-comparable; they must not be treated as parse errors.
  const versionedSources = sources.filter((s) => s.version !== null);
  if (versionedSources.length > 1) {
    const majors: number[] = [];
    for (const s of versionedSources) {
      const version = s.version!;
      const parsed = parseVersion(version);
      if (!parsed) {
        if (version === "lts/*" || version === "lts") {
          continue;
        }
        throw new PagesError({
          code: "INVALID_NODE_VERSION",
          stage: "runtime",
          message: `Invalid runtime version "${version}" in ${s.file}.`,
          remediation: "Specify a valid version (e.g. 26, 26.0.0, or lts/*).",
        });
      }
      majors.push(parsed.major);
    }
    const uniqueMajors = [...new Set(majors)];
    if (uniqueMajors.length > 1) {
      const details = versionedSources.map((s) => `${s.file}: ${s.version}`).join(", ");
      throw new PagesError({
        code: "RUNTIME_VERSION_CONFLICT",
        stage: "runtime",
        message: `Conflicting runtime versions detected: ${details}.`,
        remediation:
          "Align runtime version declarations across .nvmrc, .node-version, .tool-versions, volta.node, engines.node, and devEngines.runtime, or set the node-version input explicitly.",
      });
    }
  }

  // 4. Use the first available source (priority order: devEngines > .nvmrc > .node-version > .tool-versions > volta > engines).
  if (sources.length > 0) {
    const primary = sources[0]!;
    const runtime = primary.runtime;
    const version = primary.version;
    const sourceMap: Record<string, RuntimeDetectionResult["source"]> = {
      "package.json (devEngines.runtime)": "devEngines",
      ".nvmrc": "nvmrc",
      ".node-version": "node-version",
      ".tool-versions": "tool-versions",
      "package.json (volta.node)": "volta",
      "package.json (engines.node)": "engines",
    };

    if (runtime === "bun") {
      if (version) {
        validateBunVersion(version, primary.file);
      }
      return {
        runtime: "bun",
        version,
        source: sourceMap[primary.file] ?? "devEngines",
        configFile: primary.file,
      };
    }

    // node
    if (version) {
      validateNodeVersion(version, primary.file);
    } else {
      // No version declared (e.g. devEngines.runtime = "node" without version).
      // Fall back to default LTS.
      return {
        runtime: "node",
        version: DEFAULT_NODE_VERSION,
        source: sourceMap[primary.file] ?? "devEngines",
        configFile: primary.file,
      };
    }
    return {
      runtime: "node",
      version,
      source: sourceMap[primary.file] ?? "devEngines",
      configFile: primary.file,
    };
  }

  // 5. Default fallback - Node.js LTS
  return { runtime: "node", version: DEFAULT_NODE_VERSION, source: "default", configFile: null };
}

export function resolveRuntimeVersion(detection: RuntimeDetectionResult): string | null {
  return detection.version;
}
