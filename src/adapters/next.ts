import type { FrameworkMatch, ProjectContext } from "@/src/types/index.js";
import {
  findConfigFile,
  hasDependency,
  matchQuotedProperty,
  readTextSafe,
  sanitizeStaticOutputDir,
  type FrameworkAdapter,
} from "@/src/adapters/types.js";

const NEXT_CONFIGS = ["next.config.ts", "next.config.mjs", "next.config.js", "next.config.cjs"];

export const nextAdapter: FrameworkAdapter = {
  id: "next",
  detect(context: ProjectContext): FrameworkMatch | null {
    const hasNext = hasDependency(context, "next");
    const configPath = findConfigFile(context, NEXT_CONFIGS);
    if (!hasNext) {
      return null;
    }

    if (!configPath) {
      return {
        id: "next",
        confidence: "high",
        defaultBuildCommand: null,
        defaultOutputDir: null,
        supported: false,
        reason: "Detected Next.js without a next.config.* enabling static export.",
        unsupportedReason:
          "Next.js defaults to server-rendered output. Static hosting requires `output: 'export'` in next.config.*.",
        remediation:
          "Add `output: 'export'` to next.config.mjs/ts (and disable server-only features), or specify build-command and output-dir explicitly.",
      };
    }

    const content = readTextSafe(configPath) ?? "";
    const outputMode = matchQuotedProperty(content, "output");
    if (outputMode !== "export") {
      return {
        id: "next",
        confidence: "high",
        defaultBuildCommand: null,
        defaultOutputDir: null,
        supported: false,
        reason: outputMode
          ? `Detected Next.js with output: '${outputMode}'.`
          : "Detected Next.js without output: 'export'.",
        unsupportedReason: outputMode
          ? `Next.js output mode "${outputMode}" is not a static export and cannot be hosted as static files.`
          : "Next.js is not configured with `output: 'export'`; server-rendered output is unsupported.",
        remediation:
          "Set `output: 'export'` in next.config.* to produce static HTML/CSS/JS output in `out/`.",
      };
    }

    const distDir = sanitizeStaticOutputDir(matchQuotedProperty(content, "distDir"));

    return {
      id: "next",
      confidence: "high",
      defaultBuildCommand: "next build",
      defaultOutputDir: distDir ?? "out",
      supported: true,
      reason: "Detected Next.js configured with static export (`output: 'export'`).",
    };
  },
};
