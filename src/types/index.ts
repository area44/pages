export type PackageManager = "pnpm" | "npm" | "yarn" | "bun";
export type PackageManagerInput = "auto" | PackageManager;
export type SiteType = "project" | "user";
export type SiteTypeInput = "auto" | SiteType;
export type ActionPhase = "full" | "prepare" | "cache-path" | "build";

export type Stage =
  | "inputs"
  | "context"
  | "package-manager"
  | "cache"
  | "install"
  | "build-resolution"
  | "build"
  | "output-validation"
  | "base-path"
  | "outputs";

export interface ActionInputs {
  nodeVersion: string;
  packageManager: PackageManagerInput;
  installCommand: string;
  buildCommand: string;
  outputDir: string;
  workingDirectory: string;
  cache: boolean;
  siteType: SiteTypeInput;
  basePath: string;
}

export interface PackageJson {
  name?: string;
  version?: string;
  private?: boolean;
  packageManager?: string;
  workspaces?: string[] | { packages?: string[] };
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

export interface ProjectContext {
  workspaceRoot: string;
  projectDir: string;
  relativeWorkingDirectory: string;
  isMonorepoPackage: boolean;
  packageJsonPath: string | null;
  packageJson: PackageJson | null;
  workspaceRootPackageJsonPath: string | null;
  workspaceRootPackageJson: PackageJson | null;
  configFiles: string[];
}

export type LockfileEvidence = {
  packageManager: PackageManager;
  fileName: string;
  filePath: string;
  location: "project" | "workspace-root";
};

export interface PackageManagerDetectionResult {
  packageManager: PackageManager;
  version: string | null;
  source: "packageManager" | "lockfile" | "explicit" | "explicit-override";
  lockfilePath: string | null;
  lockfileName: string | null;
  yarnGeneration: "classic" | "berry" | null;
  warning: string | null;
}

export type InstallCommandMode = "auto" | "shorthand" | "custom";

export interface InstallPlan {
  mode: InstallCommandMode;
  packageManager: PackageManager;
  displayCommand: string;
  executable?: string;
  args?: string[];
  shellCommand?: string;
  cwd: string;
  usesImmutableFlag: boolean;
}

export type FrameworkId =
  | "vite"
  | "astro"
  | "angular"
  | "sveltekit"
  | "nuxt"
  | "next"
  | "static"
  | "custom";

export interface FrameworkMatch {
  id: FrameworkId;
  confidence: "high" | "medium" | "low";
  defaultBuildCommand: string | null;
  defaultOutputDir: string | null;
  supported: boolean;
  reason: string;
  unsupportedReason?: string;
  remediation?: string;
}

export type BuildStrategySource =
  | "explicit"
  | "package-script"
  | "framework-adapter"
  | "static-no-build";

export interface BuildPlan {
  source: BuildStrategySource;
  framework: FrameworkId | null;
  requiresExecution: boolean;
  displayCommand: string;
  executable?: string;
  args?: string[];
  shellCommand?: string;
  cwd: string;
  defaultOutputDir: string | null;
  notes: string[];
}

export interface BasePathResolution {
  basePath: string | null;
  siteType: SiteType | null;
  source: "explicit" | "github-repository" | "custom-domain" | "unresolved";
  warning: string | null;
}

export interface OutputValidationResult {
  resolvedPath: string;
  relativeToWorkspace: string;
  relativeToProject: string;
  fileCount: number;
  hasIndexHtml: boolean;
  warnings: string[];
}

export interface CachePlan {
  shouldCache: boolean;
  key: string;
  restoreKeys: string[];
  lockfilePath: string | null;
  cachePath: string | null;
  reason: string;
}

export interface ActionOutputs {
  "output-dir": string;
  "package-manager": PackageManager | "";
  "node-version": string;
  "base-path": string;
}
