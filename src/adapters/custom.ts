import type { FrameworkMatch } from "@/src/types/index.js";

export function createCustomMatch(reason: string): FrameworkMatch {
  return {
    id: "custom",
    confidence: "high",
    defaultBuildCommand: null,
    defaultOutputDir: null,
    supported: true,
    reason,
  };
}
