import type { FrameworkMatch, ProjectContext } from "@/src/types/index.js";
import {
  findConfigFile,
  hasDependency,
  matchQuotedProperty,
  readTextSafe,
  sanitizeStaticOutputDir,
  type FrameworkAdapter,
} from "@/src/adapters/types.js";

const VITE_CONFIGS = [
  "vite.config.ts",
  "vite.config.mts",
  "vite.config.cts",
  "vite.config.js",
  "vite.config.mjs",
  "vite.config.cjs",
];

export const viteAdapter: FrameworkAdapter = {
  id: "vite",
  detect(context: ProjectContext): FrameworkMatch | null {
    const hasVite = hasDependency(context, "vite");
    const configPath = findConfigFile(context, VITE_CONFIGS);
    if (!hasVite || !configPath) {
      if (hasVite && !configPath && context.configFiles.includes("index.html")) {
        return {
          id: "vite",
          confidence: "medium",
          defaultBuildCommand: "vite build",
          defaultOutputDir: "dist",
          supported: true,
          reason: "Detected vite dependency with index.html.",
        };
      }
      return null;
    }

    const content = readTextSafe(configPath) ?? "";
    const outDirMatch = sanitizeStaticOutputDir(matchQuotedProperty(content, "outDir"));

    return {
      id: "vite",
      confidence: "high",
      defaultBuildCommand: "vite build",
      defaultOutputDir: outDirMatch ?? "dist",
      supported: true,
      reason: "Detected vite dependency and Vite configuration file.",
    };
  },
};
