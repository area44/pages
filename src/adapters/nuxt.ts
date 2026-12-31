import type { FrameworkMatch, ProjectContext } from "@/src/types/index.js";
import {
  findConfigFile,
  hasDependency,
  matchQuotedProperty,
  readTextSafe,
  type FrameworkAdapter,
} from "@/src/adapters/types.js";

const NUXT_CONFIGS = ["nuxt.config.ts", "nuxt.config.js", "nuxt.config.mjs", "nuxt.config.cjs"];
const SERVER_PRESETS = new Set([
  "node-server",
  "node",
  "bun",
  "deno-server",
  "aws-lambda",
  "vercel",
  "netlify",
]);

export const nuxtAdapter: FrameworkAdapter = {
  id: "nuxt",
  detect(context: ProjectContext): FrameworkMatch | null {
    const hasNuxt = hasDependency(context, "nuxt");
    const configPath = findConfigFile(context, NUXT_CONFIGS);
    if (!hasNuxt || !configPath) {
      return null;
    }

    const content = readTextSafe(configPath) ?? "";
    const preset = matchQuotedProperty(content, "preset");
    if (preset && SERVER_PRESETS.has(preset)) {
      return {
        id: "nuxt",
        confidence: "high",
        defaultBuildCommand: null,
        defaultOutputDir: null,
        supported: false,
        reason: `Detected Nuxt configured with server preset "${preset}".`,
        unsupportedReason: `Nuxt Nitro preset "${preset}" produces server output rather than a static website.`,
        remediation:
          "Configure a static build (e.g. `nuxt generate` and preset 'static' or remove the server preset) for static hosting.",
      };
    }

    return {
      id: "nuxt",
      confidence: "high",
      defaultBuildCommand: "nuxt generate",
      defaultOutputDir: ".output/public",
      supported: true,
      reason: "Detected Nuxt project; using static generation (`nuxt generate`).",
    };
  },
};
