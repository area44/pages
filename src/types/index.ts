export type PackageManager = "pnpm" | "npm" | "bun";
export type PackageManagerInput = "auto" | PackageManager;

export type Runtime = "node" | "bun";
export type RuntimeInput = "auto" | Runtime;

export type ActionPhase = "detect" | "build";

export type Stage =
  | "inputs"
  | "context"
  | "runtime"
  | "package-manager"
  | "cache"
  | "install"
  | "build-resolution"
  | "build"
  | "output-validation"
  | "environment"
  | "outputs";

export interface ActionInputs {
  nodeVersion: string | null;
  runtime: RuntimeInput;
  packageManager: PackageManagerInput;
  installCommand: string;
  buildCommand: string;
  outputDir: string;
  workingDirectory: string;
  cache: boolean;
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
  engines?: { node?: string };
  volta?: { node?: string };
  devEngines?: {
    runtime?: string | { name?: string; version?: string; onFail?: string };
    packageManager?: string | { name?: string; version?: string; onFail?: string };
  };
}

export interface ProjectContext {
  workspaceRoot: string;
  projectDir: string;
  relativeWorkingDirectory: string;
  isMonorepoPackage: boolean;
  monorepoRoot: string | null;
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

export type RuntimeSource =
  | "nvmrc"
  | "node-version"
  | "tool-versions"
  | "volta"
  | "engines"
  | "devEngines"
  | "explicit"
  | "default";

export interface RuntimeDetectionResult {
  runtime: Runtime;
  version: string | null;
  source: RuntimeSource;
  configFile: string | null;
}

export interface PackageManagerDetectionResult {
  packageManager: PackageManager;
  version: string | null;
  source: "packageManager" | "lockfile" | "explicit" | "explicit-override";
  lockfilePath: string | null;
  lockfileName: string | null;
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

export interface PagesEnv {
  base: string | null;
  url: string | null;
}

export interface CachePlan {
  shouldCache: boolean;
  key: string;
  restoreKeys: string[];
  lockfilePath: string | null;
  cachePath: string | null;
  reason: string;
}

export interface DetectionOutputs {
  runtime: string;
  "runtime-version": string;
  "node-version": string;
  "bun-version": string;
  "package-manager": string;
  "package-manager-version": string;
  "should-cache": string;
  "working-directory": string;
  "needs-node": string;
}

export interface ActionOutputs {
  "output-dir": string;
  "package-manager": PackageManager | "";
  "node-version": string;
  runtime: Runtime;
  "runtime-version": string;
}

export interface OutputValidationResult {
  resolvedPath: string;
  relativeToWorkspace: string;
  relativeToProject: string;
  fileCount: number;
  hasIndexHtml: boolean;
  warnings: string[];
}
