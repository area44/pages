import { join } from "node:path";
import type { FrameworkMatch, ProjectContext } from "@/src/types/index.js";
import {
  findConfigFile,
  hasDependency,
  readTextSafe,
  sanitizeStaticOutputDir,
  type FrameworkAdapter,
} from "@/src/adapters/types.js";

interface AngularConfig {
  defaultProject?: string;
  projects?: Record<
    string,
    {
      projectType?: string;
      architect?: {
        build?: {
          builder?: string;
          options?: {
            outputPath?: string | { base?: string; browser?: string };
            outputMode?: string;
            ssr?: boolean | Record<string, unknown>;
          };
        };
      };
    }
  >;
}

function resolveAngularOutputPath(
  outputPath: string | { base?: string; browser?: string } | undefined,
  builder: string | undefined,
  projectName: string,
): string {
  if (typeof outputPath === "string") {
    const cleaned = sanitizeStaticOutputDir(outputPath);
    if (cleaned) {
      if (
        builder === "@angular/build:application" ||
        builder === "@angular-devkit/build-angular:application"
      ) {
        return `${cleaned}/browser`;
      }
      return cleaned;
    }
  }
  if (outputPath && typeof outputPath === "object") {
    const base = sanitizeStaticOutputDir(outputPath.base ?? null) ?? `dist/${projectName}`;
    const browser =
      outputPath.browser !== undefined ? sanitizeStaticOutputDir(outputPath.browser) : "browser";
    return browser ? `${base}/${browser}` : base;
  }
  if (
    builder === "@angular/build:application" ||
    builder === "@angular-devkit/build-angular:application"
  ) {
    return `dist/${projectName}/browser`;
  }
  return `dist/${projectName}`;
}

export const angularAdapter: FrameworkAdapter = {
  id: "angular",
  detect(context: ProjectContext): FrameworkMatch | null {
    const hasAngular = hasDependency(context, "@angular/core");
    const configPath = findConfigFile(context, ["angular.json"]);
    if (!hasAngular || !configPath) {
      return null;
    }

    const raw = readTextSafe(configPath);
    if (!raw) {
      return null;
    }

    let config: AngularConfig;
    try {
      config = JSON.parse(raw) as AngularConfig;
    } catch {
      return {
        id: "angular",
        confidence: "low",
        defaultBuildCommand: null,
        defaultOutputDir: null,
        supported: false,
        reason: "Detected angular.json but failed to parse JSON.",
        unsupportedReason: `Could not parse ${join(context.relativeWorkingDirectory, "angular.json")}.`,
        remediation:
          "Fix JSON syntax errors in angular.json or set build-command and output-dir explicitly.",
      };
    }

    const projectEntries = Object.entries(config.projects ?? {}).filter(
      ([, proj]) => !proj.projectType || proj.projectType === "application",
    );

    if (projectEntries.length === 0) {
      return null;
    }

    let selected: [string, NonNullable<AngularConfig["projects"]>[string]] | undefined;
    if (config.defaultProject && config.projects?.[config.defaultProject]) {
      selected = [config.defaultProject, config.projects[config.defaultProject]!];
    } else if (projectEntries.length === 1) {
      selected = projectEntries[0];
    } else {
      return {
        id: "angular",
        confidence: "medium",
        defaultBuildCommand: null,
        defaultOutputDir: null,
        supported: false,
        reason: "Multiple Angular application projects found in angular.json.",
        unsupportedReason:
          "Cannot safely choose among multiple Angular applications without explicit configuration.",
        remediation:
          "Set build-command and output-dir explicitly for the target Angular application.",
      };
    }

    if (!selected) {
      return null;
    }

    const [projectName, project] = selected;
    const buildTarget = project.architect?.build;
    const options = buildTarget?.options;

    if (options?.outputMode === "server" || options?.ssr) {
      return {
        id: "angular",
        confidence: "high",
        defaultBuildCommand: null,
        defaultOutputDir: null,
        supported: false,
        reason: "Detected Angular SSR configuration in angular.json.",
        unsupportedReason:
          "Angular SSR/server output mode is not supported for static-only builds.",
        remediation:
          "Configure static prerendering/browser-only output in angular.json (remove ssr/server outputMode).",
      };
    }

    const defaultOutputDir = resolveAngularOutputPath(
      options?.outputPath,
      buildTarget?.builder,
      projectName,
    );

    return {
      id: "angular",
      confidence: "high",
      defaultBuildCommand: "ng build",
      defaultOutputDir,
      supported: true,
      reason: `Detected Angular application "${projectName}" in angular.json.`,
    };
  },
};
