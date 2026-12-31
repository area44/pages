import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import type { FrameworkMatch, ProjectContext } from "@/src/types/index.js";
import type { FrameworkAdapter } from "@/src/adapters/types.js";

const STATIC_CANDIDATE_DIRS = ["public", "site", "dist", "build", "out", "docs"];

export const staticAdapter: FrameworkAdapter = {
  id: "static",
  detect(context: ProjectContext): FrameworkMatch | null {
    // Only consider plain static no-build when there is no build script.
    if (context.packageJson?.scripts?.build) {
      return null;
    }

    const matches = STATIC_CANDIDATE_DIRS.filter((dirName) => {
      const full = join(context.projectDir, dirName);
      if (!existsSync(full)) {
        return false;
      }
      if (!statSync(full).isDirectory()) {
        return false;
      }
      return existsSync(join(full, "index.html"));
    });

    if (matches.length === 1) {
      return {
        id: "static",
        confidence: "medium",
        defaultBuildCommand: null,
        defaultOutputDir: matches[0]!,
        supported: true,
        reason: `Detected plain static site directory "${matches[0]}" containing index.html.`,
      };
    }

    if (matches.length > 1) {
      return {
        id: "static",
        confidence: "low",
        defaultBuildCommand: null,
        defaultOutputDir: null,
        supported: false,
        reason: `Multiple static candidate directories found: ${matches.join(", ")}.`,
        unsupportedReason:
          "Cannot choose among multiple static directories containing index.html without explicit output-dir.",
        remediation: `Set output-dir explicitly to one of: ${matches.join(", ")}.`,
      };
    }

    return null;
  },
};
