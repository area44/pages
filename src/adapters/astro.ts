import type { FrameworkMatch, ProjectContext } from "@/src/types/index.js";
import {
  findConfigFile,
  hasDependency,
  matchQuotedProperty,
  readTextSafe,
  sanitizeStaticOutputDir,
  type FrameworkAdapter,
} from "@/src/adapters/types.js";

const ASTRO_CONFIGS = [
  "astro.config.mjs",
  "astro.config.ts",
  "astro.config.js",
  "astro.config.cjs",
];

export const astroAdapter: FrameworkAdapter = {
  id: "astro",
  detect(context: ProjectContext): FrameworkMatch | null {
    const hasAstro = hasDependency(context, "astro");
    const configPath = findConfigFile(context, ASTRO_CONFIGS);
    if (!hasAstro && !configPath) {
      return null;
    }

    if (!hasAstro || !configPath) {
      return {
        id: "astro",
        confidence: "low",
        defaultBuildCommand: null,
        defaultOutputDir: null,
        supported: false,
        reason: "Partial Astro project detected (missing either astro dependency or config file).",
        unsupportedReason:
          "Cannot confirm Astro static output mode without both dependency and astro.config.*.",
        remediation:
          "Install astro and commit astro.config.mjs, or specify build-command and output-dir explicitly.",
      };
    }

    const content = readTextSafe(configPath) ?? "";
    const outputMode = matchQuotedProperty(content, "output");
    if (outputMode === "server") {
      return {
        id: "astro",
        confidence: "high",
        defaultBuildCommand: null,
        defaultOutputDir: null,
        supported: false,
        reason: "Detected Astro with output: 'server'.",
        unsupportedReason:
          "Astro server-rendered output (output: 'server') cannot be hosted as a static website.",
        remediation:
          "Configure output: 'static' (or remove the server adapter) in astro.config.* for static builds.",
      };
    }

    const outDir = sanitizeStaticOutputDir(matchQuotedProperty(content, "outDir"));

    return {
      id: "astro",
      confidence: "high",
      defaultBuildCommand: "astro build",
      defaultOutputDir: outDir ?? "dist",
      supported: true,
      reason: "Detected Astro static project configuration.",
    };
  },
};
