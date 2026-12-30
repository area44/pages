/* Copyright (c) 2026-present AREA44. All rights reserved. */
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { appendFileSync, existsSync, lstatSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
// src/core/errors.ts
var PagesError = class extends Error {
	code;
	stage;
	remediation;
	constructor(options) {
		super(options.message, options.cause !== void 0 ? { cause: options.cause } : void 0);
		this.name = "PagesError";
		this.code = options.code;
		this.stage = options.stage;
		this.remediation = options.remediation;
	}
	format() {
		const lines = [`[${this.stage}] ${this.code}: ${this.message}`];
		if (this.remediation) lines.push(`Remediation: ${this.remediation}`);
		return lines.join("\n");
	}
};
function isPagesError(value) {
	return value instanceof PagesError;
}
// src/core/inputs.ts
const VALID_PACKAGE_MANAGERS = /* @__PURE__ */ new Set([
	"auto",
	"pnpm",
	"npm",
	"yarn",
	"bun"
]);
const VALID_RUNTIMES = /* @__PURE__ */ new Set([
	"auto",
	"node",
	"bun"
]);
const VALID_PHASES = /* @__PURE__ */ new Set(["detect", "build"]);
function readRawInput(env, name) {
	const value = env[`INPUT_${name.toUpperCase().replaceAll("-", "_")}`];
	return value === void 0 ? "" : value.trim();
}
function rejectControlCharacters(value, field) {
	if (value.includes("\0") || value.includes("\r") || value.includes("\n")) throw new PagesError({
		code: "INVALID_INPUT",
		stage: "inputs",
		message: `Input "${field}" contains forbidden control characters (null byte or newline).`,
		remediation: `Provide a single-line value without null bytes for "${field}".`
	});
}
function parsePhase(env = process.env) {
	const raw = (env.ACTION_PHASE ?? "build").trim();
	if (raw === "") return "build";
	if (!VALID_PHASES.has(raw)) throw new PagesError({
		code: "INVALID_PHASE",
		stage: "inputs",
		message: `Unsupported ACTION_PHASE "${raw}".`,
		remediation: `Use one of: ${[...VALID_PHASES].join(", ")}.`
	});
	return raw;
}
function parseInputs(env = process.env) {
	const nodeVersionRaw = readRawInput(env, "node-version");
	const nodeVersion = nodeVersionRaw === "" || nodeVersionRaw === "auto" ? null : nodeVersionRaw;
	const runtimeRaw = (readRawInput(env, "runtime") || "auto").toLowerCase();
	const packageManagerRaw = (readRawInput(env, "package-manager") || "auto").toLowerCase();
	const installCommand = readRawInput(env, "install-command") || "auto";
	const buildCommand = readRawInput(env, "build-command") || "auto";
	const outputDir = readRawInput(env, "output-dir") || "auto";
	const workingDirectory = readRawInput(env, "working-directory") || ".";
	const cacheRaw = (readRawInput(env, "cache") || "true").toLowerCase();
	rejectControlCharacters(nodeVersionRaw ?? "", "node-version");
	rejectControlCharacters(runtimeRaw, "runtime");
	rejectControlCharacters(packageManagerRaw, "package-manager");
	rejectControlCharacters(installCommand, "install-command");
	rejectControlCharacters(buildCommand, "build-command");
	rejectControlCharacters(outputDir, "output-dir");
	rejectControlCharacters(workingDirectory, "working-directory");
	rejectControlCharacters(cacheRaw, "cache");
	if (!VALID_PACKAGE_MANAGERS.has(packageManagerRaw)) throw new PagesError({
		code: "INVALID_PACKAGE_MANAGER",
		stage: "inputs",
		message: `Invalid package-manager input "${packageManagerRaw}".`,
		remediation: "Set package-manager to one of: auto, pnpm, npm, yarn, bun."
	});
	if (!VALID_RUNTIMES.has(runtimeRaw)) throw new PagesError({
		code: "INVALID_RUNTIME",
		stage: "inputs",
		message: `Invalid runtime input "${runtimeRaw}".`,
		remediation: "Set runtime to one of: auto, node, bun."
	});
	let cache;
	if (cacheRaw === "true") cache = true;
	else if (cacheRaw === "false") cache = false;
	else throw new PagesError({
		code: "INVALID_CACHE",
		stage: "inputs",
		message: `Invalid cache input "${cacheRaw}".`,
		remediation: "Set cache to \"true\" or \"false\"."
	});
	return {
		nodeVersion,
		runtime: runtimeRaw,
		packageManager: packageManagerRaw,
		installCommand,
		buildCommand,
		outputDir,
		workingDirectory,
		cache
	};
}
// src/core/logger.ts
const SECRET_ENV_NAME_PATTERN = /(TOKEN|SECRET|PASSWORD|PASSWD|API_KEY|AUTH|PRIVATE_KEY|CREDENTIAL)/i;
const TOKEN_VALUE_PATTERNS = [
	/\bgh[pousr]_[A-Za-z0-9_]{20,}\b/g,
	/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
	/\bnpm_[A-Za-z0-9]{20,}\b/g,
	/\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi,
	/(https?:\/\/)([^:@/\s]+):([^@/\s]+)@/gi,
	/((?:token|secret|password|apikey|api_key|auth)[=:]\s*)([^\s&'"]{6,})/gi
];
function collectSecretValues(env = process.env) {
	const values = [];
	for (const [key, value] of Object.entries(env)) {
		if (!value || value.length < 8) continue;
		if (SECRET_ENV_NAME_PATTERN.test(key)) values.push(value);
	}
	return [...new Set(values)].toSorted((a, b) => b.length - a.length);
}
function redactSecrets(input, env = process.env) {
	let output = input;
	for (const secret of collectSecretValues(env)) if (output.includes(secret)) output = output.split(secret).join("***");
	output = output.replace(TOKEN_VALUE_PATTERNS[0], "***").replace(TOKEN_VALUE_PATTERNS[1], "***").replace(TOKEN_VALUE_PATTERNS[2], "***").replace(TOKEN_VALUE_PATTERNS[3], "Bearer ***").replace(TOKEN_VALUE_PATTERNS[4], "$1***:***@").replace(TOKEN_VALUE_PATTERNS[5], "$1***");
	return output;
}
function escapeAnnotation(value) {
	return value.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
}
function createLogger(env = process.env) {
	const isActions = env.GITHUB_ACTIONS === "true";
	const debugEnabled = env.RUNNER_DEBUG === "1" || env.ACTIONS_STEP_DEBUG === "true";
	const sanitize = (msg) => redactSecrets(msg, env);
	return {
		info(message) {
			process.stdout.write(`${sanitize(message)}\n`);
		},
		warn(message) {
			const clean = sanitize(message);
			if (isActions) process.stdout.write(`::warning::${escapeAnnotation(clean)}\n`);
			else process.stderr.write(`WARNING: ${clean}\n`);
		},
		error(message) {
			const clean = sanitize(message);
			if (isActions) process.stdout.write(`::error::${escapeAnnotation(clean)}\n`);
			else process.stderr.write(`ERROR: ${clean}\n`);
		},
		group(title) {
			const clean = sanitize(title);
			if (isActions) process.stdout.write(`::group::${clean}\n`);
			else process.stdout.write(`\n--- ${clean} ---\n`);
		},
		endGroup() {
			if (isActions) process.stdout.write("::endgroup::\n");
		},
		debug(message) {
			if (!debugEnabled) return;
			const clean = sanitize(message);
			if (isActions) process.stdout.write(`::debug::${escapeAnnotation(clean)}\n`);
			else process.stdout.write(`DEBUG: ${clean}\n`);
		}
	};
}
// src/core/outputs.ts
function formatOutputEntry(name, value) {
	if (!value.includes("\n") && !value.includes("\r")) return `${name}=${value}\n`;
	let delimiter = `EOF_${randomBytes(12).toString("hex")}`;
	while (value.includes(delimiter)) delimiter = `EOF_${randomBytes(12).toString("hex")}`;
	return `${name}<<${delimiter}\n${value}\n${delimiter}\n`;
}
function setOutputs(outputs, env = process.env) {
	const outputFile = env.GITHUB_OUTPUT;
	if (!outputFile) return;
	let content = "";
	for (const [name, value] of Object.entries(outputs)) {
		if (!/^[a-zA-Z0-9_-]+$/.test(name)) throw new PagesError({
			code: "INVALID_OUTPUT_NAME",
			stage: "outputs",
			message: `Output name "${name}" contains invalid characters.`
		});
		content += formatOutputEntry(name, value);
	}
	appendFileSync(outputFile, content, "utf8");
}
function exportEnv(vars, env = process.env) {
	const envFile = env.GITHUB_ENV;
	if (!envFile) return;
	let content = "";
	for (const [name, value] of Object.entries(vars)) {
		if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) throw new PagesError({
			code: "INVALID_ENV_NAME",
			stage: "outputs",
			message: `Environment variable name "${name}" is invalid.`
		});
		content += formatOutputEntry(name, value);
	}
	appendFileSync(envFile, content, "utf8");
}
// src/core/env.ts
const ENV_BASE = "PAGES_BASE";
const ENV_URL = "PAGES_URL";
function normalizeBasePath(raw) {
	const trimmed = raw.trim();
	if (trimmed === "" || trimmed === "/") return "/";
	const withLeading = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
	return withLeading.endsWith("/") ? withLeading : `${withLeading}/`;
}
function isValidBasePath(value) {
	if (!value.startsWith("/")) return false;
	if (value.includes("..") || value.includes("\\") || value.includes("://")) return false;
	return true;
}
function isValidUrl(value) {
	try {
		const url = new URL(value);
		return url.protocol === "http:" || url.protocol === "https:";
	} catch {
		return false;
	}
}
function readPagesEnv(env = process.env) {
	const baseRaw = env[ENV_BASE];
	const urlRaw = env[ENV_URL];
	const base = baseRaw === void 0 || baseRaw === "" ? null : normalizeBasePath(baseRaw);
	const url = urlRaw === void 0 || urlRaw === "" ? null : urlRaw.trim();
	if (base !== null && !isValidBasePath(base)) throw new PagesError({
		code: "INVALID_PAGES_BASE",
		stage: "environment",
		message: `Invalid ${ENV_BASE} "${base}". Must be a URL path starting with "/", such as "/" or "/repo/".`,
		remediation: `Set ${ENV_BASE} to a clean URL path prefix (e.g. "/", "/my-repo/").`
	});
	if (url !== null && !isValidUrl(url)) throw new PagesError({
		code: "INVALID_PAGES_URL",
		stage: "environment",
		message: `Invalid ${ENV_URL} "${url}". Must be a valid http:// or https:// URL.`,
		remediation: `Set ${ENV_URL} to a valid origin (e.g. "https://owner.github.io").`
	});
	return {
		base,
		url
	};
}
function buildPagesEnv(env) {
	const vars = {};
	if (env.base !== null) vars[ENV_BASE] = env.base;
	if (env.url !== null) vars[ENV_URL] = env.url;
	return vars;
}
function exportPagesEnv(env, targetEnv = process.env) {
	const vars = buildPagesEnv(env);
	if (Object.keys(vars).length > 0) exportEnv(vars, targetEnv);
}
// src/core/paths.ts
function assertNoNullByte(value, label, stage) {
	if (value.includes("\0")) throw new PagesError({
		code: "UNSAFE_PATH",
		stage,
		message: `${label} contains a null byte.`,
		remediation: "Remove invalid characters from the configured path."
	});
}
function isSameOrInside(candidate, boundary) {
	const rel = relative(boundary, candidate);
	return rel === "" || !rel.startsWith("..") && !isAbsolute(rel);
}
function toPosixPath(value) {
	return value.split(sep).join("/");
}
function resolveSafeRealPath(targetPath, stage, label) {
	assertNoNullByte(targetPath, label, stage);
	try {
		return realpathSync(targetPath);
	} catch (error) {
		throw new PagesError({
			code: "PATH_NOT_FOUND",
			stage,
			message: `${label} does not exist or cannot be resolved: ${targetPath}`,
			remediation: "Verify the configured path exists and is accessible.",
			cause: error
		});
	}
}
function resolveWithinBoundary(baseDir, inputPath, boundaryDir, stage, label) {
	assertNoNullByte(inputPath, label, stage);
	const resolved = isAbsolute(inputPath) ? resolve(inputPath) : resolve(baseDir, inputPath);
	if (!isSameOrInside(resolved, boundaryDir)) throw new PagesError({
		code: "PATH_ESCAPE",
		stage,
		message: `${label} "${inputPath}" escapes the permitted boundary (${boundaryDir}).`,
		remediation: "Use a path inside the repository workspace."
	});
	return resolved;
}
function containsPathSegment(targetPath, boundaryDir, segment) {
	const rel = relative(boundaryDir, targetPath);
	if (rel.startsWith("..") || isAbsolute(rel)) return false;
	return rel.split(sep).includes(segment);
}
// src/detection/workspace.ts
const LOCKFILE_CANDIDATES = [
	{
		fileName: "pnpm-lock.yaml",
		packageManager: "pnpm"
	},
	{
		fileName: "package-lock.json",
		packageManager: "npm"
	},
	{
		fileName: "yarn.lock",
		packageManager: "yarn"
	},
	{
		fileName: "bun.lock",
		packageManager: "bun"
	}
];
function readPackageJson(packageJsonPath) {
	if (!existsSync(packageJsonPath)) return null;
	let raw;
	try {
		raw = readFileSync(packageJsonPath, "utf8");
	} catch (error) {
		throw new PagesError({
			code: "PACKAGE_JSON_READ_FAILED",
			stage: "context",
			message: `Failed to read ${packageJsonPath}.`,
			remediation: "Verify file permissions and path validity.",
			cause: error
		});
	}
	let parsed;
	try {
		parsed = JSON.parse(raw);
	} catch (error) {
		throw new PagesError({
			code: "PACKAGE_JSON_INVALID",
			stage: "context",
			message: `Invalid JSON in ${packageJsonPath}.`,
			remediation: "Fix JSON syntax errors in package.json.",
			cause: error
		});
	}
	if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw new PagesError({
		code: "PACKAGE_JSON_INVALID",
		stage: "context",
		message: `Expected an object in ${packageJsonPath}.`,
		remediation: "Ensure package.json contains a top-level JSON object."
	});
	return parsed;
}
function findAncestorDirs(startDir, stopDir) {
	const dirs = [];
	let current = resolve(startDir);
	const boundary = resolve(stopDir);
	while (isSameOrInside(current, boundary)) {
		dirs.push(current);
		if (current === boundary) break;
		const parent = dirname(current);
		if (parent === current) break;
		current = parent;
	}
	return dirs;
}
function findLockfiles(projectDir, workspaceRoot) {
	const dirs = findAncestorDirs(projectDir, workspaceRoot);
	const evidence = [];
	for (const dir of dirs) {
		const location = dir === resolve(projectDir) ? "project" : "workspace-root";
		for (const candidate of LOCKFILE_CANDIDATES) {
			const filePath = join(dir, candidate.fileName);
			if (existsSync(filePath)) evidence.push({
				packageManager: candidate.packageManager,
				fileName: candidate.fileName,
				filePath,
				location
			});
		}
	}
	return evidence;
}
// src/detection/project.ts
function resolveProjectContext(inputs, env = process.env) {
	const rawWorkspace = env.GITHUB_WORKSPACE || process.cwd();
	const workspaceRoot = resolveSafeRealPath(resolve(rawWorkspace), "context", "Workspace root");
	if (!statSync(workspaceRoot).isDirectory()) throw new PagesError({
		code: "WORKSPACE_NOT_DIRECTORY",
		stage: "context",
		message: `Workspace root is not a directory: ${workspaceRoot}`
	});
	const candidateProjectDir = resolveWithinBoundary(workspaceRoot, inputs.workingDirectory, workspaceRoot, "context", "working-directory");
	if (!existsSync(candidateProjectDir)) throw new PagesError({
		code: "WORKING_DIRECTORY_MISSING",
		stage: "context",
		message: `working-directory does not exist: ${inputs.workingDirectory}`,
		remediation: "Set working-directory to an existing directory inside the repository."
	});
	const projectDir = resolveSafeRealPath(candidateProjectDir, "context", "working-directory");
	if (!isSameOrInside(projectDir, workspaceRoot)) throw new PagesError({
		code: "WORKING_DIRECTORY_SYMLINK_ESCAPE",
		stage: "context",
		message: `working-directory "${inputs.workingDirectory}" resolves outside the workspace root via symlink.`,
		remediation: "Point working-directory to a real directory inside the repository workspace."
	});
	if (!statSync(projectDir).isDirectory()) throw new PagesError({
		code: "WORKING_DIRECTORY_NOT_DIRECTORY",
		stage: "context",
		message: `working-directory is not a directory: ${inputs.workingDirectory}`,
		remediation: "Set working-directory to a directory, not a file."
	});
	const relWorkingDir = toPosixPath(relative(workspaceRoot, projectDir)) || ".";
	const isMonorepoPackage = projectDir !== workspaceRoot;
	const packageJsonPathCandidate = join(projectDir, "package.json");
	const packageJson = readPackageJson(packageJsonPathCandidate);
	const packageJsonPath = packageJson !== null ? packageJsonPathCandidate : null;
	const workspaceRootPkgCandidate = join(workspaceRoot, "package.json");
	const workspaceRootPackageJson = isMonorepoPackage ? readPackageJson(workspaceRootPkgCandidate) : packageJson;
	const workspaceRootPackageJsonPath = workspaceRootPackageJson !== null ? workspaceRootPkgCandidate : null;
	let configFiles = [];
	try {
		configFiles = readdirSync(projectDir).filter((name) => name !== "node_modules" && name !== ".git");
	} catch {
		configFiles = [];
	}
	return {
		workspaceRoot,
		projectDir,
		relativeWorkingDirectory: relWorkingDir,
		isMonorepoPackage,
		packageJsonPath,
		packageJson,
		workspaceRootPackageJsonPath,
		workspaceRootPackageJson,
		configFiles
	};
}
// src/detection/runtime.ts
const DEFAULT_NODE_VERSION = "lts/*";
const MIN_NODE_MAJOR = 26;
const MIN_BUN_MAJOR$1 = 1;
const LTS_SELECTOR = /^lts(?:\/.*)?$/i;
function isLtsSelector(version) {
	return LTS_SELECTOR.test(version.trim());
}
function parseVersion(version) {
	const match = /^v?(\d+)(?:\.(\d+)(?:\.(\d+))?)?$/.exec(version.trim());
	if (!match) return null;
	return {
		major: Number.parseInt(match[1], 10),
		minor: Number.parseInt(match[2] ?? "0", 10),
		patch: Number.parseInt(match[3] ?? "0", 10)
	};
}
function validateNodeVersion(version, configFile) {
	if (isLtsSelector(version)) return;
	const parsed = parseVersion(version);
	if (!parsed) throw new PagesError({
		code: "INVALID_NODE_VERSION",
		stage: "runtime",
		message: `Invalid Node.js version "${version}"${configFile ? ` in ${configFile}` : ""}.`,
		remediation: "Specify a valid Node.js version (e.g. 26, 26.0.0, or lts/*)."
	});
	if (parsed.major < MIN_NODE_MAJOR) throw new PagesError({
		code: "NODE_VERSION_TOO_OLD",
		stage: "runtime",
		message: `Node.js version "${version}"${configFile ? ` in ${configFile}` : ""} is too old. area44/pages requires Node.js ${MIN_NODE_MAJOR} or newer.`,
		remediation: `Update the Node.js version to ${MIN_NODE_MAJOR} or newer.`
	});
}
function validateBunVersion$1(version, configFile) {
	const parsed = parseVersion(version);
	if (!parsed) throw new PagesError({
		code: "INVALID_BUN_VERSION",
		stage: "runtime",
		message: `Invalid Bun version "${version}"${configFile ? ` in ${configFile}` : ""}.`,
		remediation: "Specify a valid Bun version (e.g. 1, 1.0.0)."
	});
	if (parsed.major < MIN_BUN_MAJOR$1) throw new PagesError({
		code: "BUN_VERSION_TOO_OLD",
		stage: "runtime",
		message: `Bun version "${version}"${configFile ? ` in ${configFile}` : ""} is too old. area44/pages requires Bun ${MIN_BUN_MAJOR$1} or newer.`,
		remediation: `Update the Bun version to ${MIN_BUN_MAJOR$1} or newer.`
	});
}
function readNvmrc(projectDir) {
	const path = join(projectDir, ".nvmrc");
	if (!existsSync(path)) return null;
	try {
		const content = readFileSync(path, "utf8").trim();
		return content.length > 0 ? content : null;
	} catch {
		return null;
	}
}
function readNodeVersionFile(projectDir) {
	const path = join(projectDir, ".node-version");
	if (!existsSync(path)) return null;
	try {
		const content = readFileSync(path, "utf8").trim();
		return content.length > 0 ? content : null;
	} catch {
		return null;
	}
}
function readToolVersions(projectDir) {
	const path = join(projectDir, ".tool-versions");
	if (!existsSync(path)) return null;
	try {
		const nodeLine = readFileSync(path, "utf8").split(/\r?\n/).find((line) => line.trim().startsWith("nodejs "));
		if (!nodeLine) return null;
		return nodeLine.trim().split(/\s+/)[1] || null;
	} catch {
		return null;
	}
}
function detectRuntime(context, explicitRuntime = "auto", explicitNodeVersion = null) {
	if (explicitRuntime !== "auto") {
		if (explicitRuntime === "bun") {
			const version = explicitNodeVersion ?? null;
			if (version) validateBunVersion$1(version, null);
			return {
				runtime: "bun",
				version,
				source: "explicit",
				configFile: null
			};
		}
		const version = explicitNodeVersion ?? DEFAULT_NODE_VERSION;
		validateNodeVersion(version, null);
		return {
			runtime: "node",
			version,
			source: "explicit",
			configFile: null
		};
	}
	const projectDevEngines = context.packageJson?.devEngines?.runtime;
	const rootDevEngines = context.isMonorepoPackage ? context.workspaceRootPackageJson?.devEngines?.runtime : void 0;
	const devEnginesRuntime = projectDevEngines ?? rootDevEngines;
	const devEnginesName = typeof devEnginesRuntime === "string" ? devEnginesRuntime : devEnginesRuntime?.name;
	const devEnginesVersion = typeof devEnginesRuntime === "string" ? null : devEnginesRuntime?.version ?? null;
	if (devEnginesName === "bun" || devEnginesName === "node") {
		const runtime = devEnginesName === "bun" ? "bun" : "node";
		const version = devEnginesVersion;
		if (version) {
			if (runtime === "bun") validateBunVersion$1(version, "package.json");
			else validateNodeVersion(version, "package.json");
		}
		return {
			runtime,
			version,
			source: "devEngines",
			configFile: "package.json"
		};
	}
	const nvmrc = readNvmrc(context.projectDir);
	if (nvmrc) {
		validateNodeVersion(nvmrc, ".nvmrc");
		return {
			runtime: "node",
			version: nvmrc,
			source: "nvmrc",
			configFile: ".nvmrc"
		};
	}
	const nodeVersionFile = readNodeVersionFile(context.projectDir);
	if (nodeVersionFile) {
		validateNodeVersion(nodeVersionFile, ".node-version");
		return {
			runtime: "node",
			version: nodeVersionFile,
			source: "node-version",
			configFile: ".node-version"
		};
	}
	const toolVersions = readToolVersions(context.projectDir);
	if (toolVersions) {
		validateNodeVersion(toolVersions, ".tool-versions");
		return {
			runtime: "node",
			version: toolVersions,
			source: "tool-versions",
			configFile: ".tool-versions"
		};
	}
	const voltaNode = context.packageJson?.volta?.node;
	if (voltaNode) {
		validateNodeVersion(voltaNode, "package.json (volta.node)");
		return {
			runtime: "node",
			version: voltaNode,
			source: "volta",
			configFile: "package.json"
		};
	}
	const enginesNode = context.packageJson?.engines?.node;
	if (enginesNode) {
		const exactMatch = /^(\d+(?:\.\d+)?(?:\.\d+)?)$/.exec(enginesNode.trim());
		if (exactMatch) {
			validateNodeVersion(exactMatch[1], "package.json (engines.node)");
			return {
				runtime: "node",
				version: exactMatch[1],
				source: "engines",
				configFile: "package.json"
			};
		}
		throw new PagesError({
			code: "RUNTIME_VERSION_AMBIGUOUS",
			stage: "runtime",
			message: `engines.node declares a version range "${enginesNode}" in package.json. Cannot determine exact Node.js version.`,
			remediation: "Set the node-version input explicitly, or use an exact version in engines.node."
		});
	}
	return {
		runtime: "node",
		version: DEFAULT_NODE_VERSION,
		source: "default",
		configFile: null
	};
}
// src/detection/package-manager.ts
const MIN_PNPM_MAJOR = 12;
const MIN_YARN_MAJOR = 2;
const MIN_BUN_MAJOR = 1;
const SUPPORTED_PMS = /* @__PURE__ */ new Set([
	"pnpm",
	"npm",
	"yarn",
	"bun"
]);
function parsePackageManagerField(raw) {
	const trimmed = raw.trim();
	const match = /^([a-zA-Z0-9._-]+)@([0-9][0-9A-Za-z._-]*)(?:\+[A-Za-z0-9._-]+)?$/.exec(trimmed);
	if (!match) throw new PagesError({
		code: "INVALID_PACKAGE_MANAGER_FIELD",
		stage: "package-manager",
		message: `Invalid packageManager field "${trimmed}" in package.json.`,
		remediation: "Use the format \"<name>@<version>\", such as \"pnpm@12.0.0\" or \"npm@10.9.0\"."
	});
	const name = match[1].toLowerCase();
	const version = match[2];
	if (!SUPPORTED_PMS.has(name)) throw new PagesError({
		code: "UNSUPPORTED_PACKAGE_MANAGER_FIELD",
		stage: "package-manager",
		message: `Unsupported packageManager "${name}" declared in package.json.`,
		remediation: "Supported package managers are: pnpm, npm, yarn, bun."
	});
	return {
		packageManager: name,
		version,
		raw: trimmed
	};
}
function validatePnpmVersion(version) {
	if (version === null) return;
	const major = Number.parseInt(version.split(".")[0] ?? "", 10);
	if (Number.isNaN(major) || major < MIN_PNPM_MAJOR) throw new PagesError({
		code: "UNSUPPORTED_PNPM_VERSION",
		stage: "package-manager",
		message: `pnpm version "${version}" is not supported. area44/pages requires pnpm ${MIN_PNPM_MAJOR} or newer.`,
		remediation: `Update the packageManager field or lockfile to pnpm@${MIN_PNPM_MAJOR} or newer, or explicitly set package-manager to a supported value.`
	});
}
function validateYarnVersion(version) {
	if (version === null) return;
	const major = Number.parseInt(version.split(".")[0] ?? "", 10);
	if (Number.isNaN(major) || major < MIN_YARN_MAJOR) throw new PagesError({
		code: "UNSUPPORTED_YARN_VERSION",
		stage: "package-manager",
		message: `Yarn version "${version}" is not supported. area44/pages requires Yarn ${MIN_YARN_MAJOR} or newer (Berry).`,
		remediation: `Update the packageManager field or lockfile to Yarn@${MIN_YARN_MAJOR} or newer, or explicitly set package-manager to a supported value.`
	});
}
function validateBunVersion(version) {
	if (version === null) return;
	const major = Number.parseInt(version.split(".")[0] ?? "", 10);
	if (Number.isNaN(major) || major < MIN_BUN_MAJOR) throw new PagesError({
		code: "UNSUPPORTED_BUN_VERSION",
		stage: "package-manager",
		message: `Bun version "${version}" is not supported. area44/pages requires Bun ${MIN_BUN_MAJOR} or newer.`,
		remediation: `Update the packageManager field or lockfile to Bun@${MIN_BUN_MAJOR} or newer, or explicitly set package-manager to a supported value.`
	});
}
function detectYarnGeneration(projectDir, workspaceRoot, yarnVersion) {
	if (yarnVersion) {
		const major = Number.parseInt(yarnVersion.split(".")[0] ?? "", 10);
		if (!Number.isNaN(major)) return major >= 2 ? "berry" : "classic";
	}
	const dirs = findAncestorDirs(projectDir, workspaceRoot);
	for (const dir of dirs) {
		if (existsSync(join(dir, ".yarnrc.yml")) || existsSync(join(dir, ".yarn", "releases"))) return "berry";
		const yarnLock = join(dir, "yarn.lock");
		if (existsSync(yarnLock)) try {
			const header = readFileSync(yarnLock, "utf8").slice(0, 512);
			if (/__metadata:/.test(header)) return "berry";
			if (/yarn lockfile v1/.test(header)) return "classic";
		} catch {}
	}
	return "classic";
}
function selectLockfileForPm(evidence, pm) {
	const matching = evidence.filter((entry) => entry.packageManager === pm);
	if (matching.length === 0) return null;
	const projectLevel = matching.find((entry) => entry.location === "project");
	if (projectLevel) return projectLevel;
	return matching[0];
}
function hasProjectDependencies(context) {
	const pkg = context.packageJson ?? context.workspaceRootPackageJson;
	if (!pkg) return false;
	return Object.keys(pkg.dependencies ?? {}).length > 0 || Object.keys(pkg.devDependencies ?? {}).length > 0 || Object.keys(pkg.peerDependencies ?? {}).length > 0;
}
function detectPackageManager(context, explicitInput) {
	function readPmField(pkg) {
		const de = pkg?.devEngines?.packageManager;
		if (typeof de === "string") return de;
		if (de && typeof de === "object" && de.name) return de.version ? `${de.name}@${de.version}` : de.name;
		return pkg?.packageManager;
	}
	const projectPmRaw = readPmField(context.packageJson);
	const rootPmRaw = context.isMonorepoPackage ? readPmField(context.workspaceRootPackageJson) : void 0;
	if (explicitInput === "auto" && context.packageJson?.devEngines?.packageManager && context.packageJson?.packageManager && context.packageJson.devEngines.packageManager !== context.packageJson.packageManager) throw new PagesError({
		code: "PACKAGE_MANAGER_CONFLICT",
		stage: "package-manager",
		message: `Conflicting packageManager evidence: devEngines declares "${context.packageJson.devEngines.packageManager}" but packageManager declares "${context.packageJson.packageManager}".`,
		remediation: "Align devEngines.packageManager and packageManager, or explicitly set package-manager input."
	});
	let projectPm = null;
	let rootPm = null;
	try {
		projectPm = projectPmRaw ? parsePackageManagerField(projectPmRaw) : null;
		rootPm = rootPmRaw ? parsePackageManagerField(rootPmRaw) : null;
	} catch (error) {
		if (explicitInput === "auto") throw error;
	}
	if (projectPm && rootPm && projectPm.packageManager !== rootPm.packageManager) {
		if (explicitInput === "auto") throw new PagesError({
			code: "PACKAGE_MANAGER_CONFLICT",
			stage: "package-manager",
			message: `Conflicting packageManager fields: project declares "${projectPm.raw}" but workspace root declares "${rootPm.raw}".`,
			remediation: "Align packageManager fields or explicitly set the package-manager input to override detection."
		});
	}
	const declaredPm = projectPm ?? rootPm;
	const lockfiles = findLockfiles(context.projectDir, context.workspaceRoot);
	const lockfilePms = [...new Set(lockfiles.map((l) => l.packageManager))];
	const lockfileSummary = lockfiles.map((l) => `${l.fileName} (${l.location})`).join(", ");
	const buildResult = (pm, version, source, warning) => {
		if (pm === "pnpm") validatePnpmVersion(version);
		else if (pm === "yarn") validateYarnVersion(version);
		else if (pm === "bun") validateBunVersion(version);
		const chosenLockfile = selectLockfileForPm(lockfiles, pm);
		const yarnGeneration = pm === "yarn" ? detectYarnGeneration(context.projectDir, context.workspaceRoot, version) : null;
		return {
			packageManager: pm,
			version,
			source,
			lockfilePath: chosenLockfile?.filePath ?? null,
			lockfileName: chosenLockfile?.fileName ?? null,
			yarnGeneration,
			warning
		};
	};
	if (explicitInput !== "auto") {
		const conflicts = [];
		if (declaredPm && declaredPm.packageManager !== explicitInput) conflicts.push(`packageManager field declares "${declaredPm.raw}"`);
		if (lockfilePms.filter((pm) => pm !== explicitInput).length > 0) conflicts.push(`found lockfiles: ${lockfileSummary}`);
		if (conflicts.length > 0) return buildResult(explicitInput, null, "explicit-override", `Explicit package-manager "${explicitInput}" overrides detected evidence (${conflicts.join("; ")}).`);
		return buildResult(explicitInput, declaredPm && declaredPm.packageManager === explicitInput ? declaredPm.version : null, "explicit", null);
	}
	if (declaredPm) {
		const otherLockfilePms = lockfilePms.filter((pm) => pm !== declaredPm.packageManager);
		if (otherLockfilePms.length > 0) throw new PagesError({
			code: "PACKAGE_MANAGER_CONFLICT",
			stage: "package-manager",
			message: `Conflicting package manager evidence: packageManager declares "${declaredPm.raw}", but lockfiles indicate ${otherLockfilePms.join(", ")} (${lockfileSummary}).`,
			remediation: `Remove the stale lockfile(s), update packageManager, or explicitly set package-manager: ${declaredPm.packageManager}.`
		});
		return buildResult(declaredPm.packageManager, declaredPm.version, "packageManager", null);
	}
	if (lockfilePms.length > 1) throw new PagesError({
		code: "PACKAGE_MANAGER_AMBIGUOUS",
		stage: "package-manager",
		message: `Multiple package manager lockfiles detected: ${lockfileSummary}.`,
		remediation: "Keep a single lockfile, declare a packageManager field in package.json, or set package-manager explicitly."
	});
	if (lockfilePms.length === 1) return buildResult(lockfilePms[0], null, "lockfile", null);
	throw new PagesError({
		code: "PACKAGE_MANAGER_NOT_DETECTED",
		stage: "package-manager",
		message: "Could not detect package manager: no packageManager field or supported lockfile (pnpm-lock.yaml, package-lock.json, yarn.lock, bun.lock) was found.",
		remediation: "Commit a lockfile, add a packageManager field to package.json, or set the package-manager input explicitly."
	});
}
// src/core/process.ts
function buildSpawnArgs(options) {
	if (options.shellCommand !== void 0) return {
		command: options.shellCommand,
		args: [],
		shell: true
	};
	if (options.executable !== void 0) return {
		command: options.executable,
		args: options.args ?? [],
		shell: false
	};
	throw new PagesError({
		code: "INTERNAL_COMMAND_SPEC",
		stage: options.stage,
		message: "Process invocation requires either executable+args or shellCommand."
	});
}
function runCommand(options) {
	const spec = buildSpawnArgs(options);
	const env = options.env ?? process.env;
	const safeDisplay = redactSecrets(options.displayCommand, env);
	return new Promise((resolvePromise, rejectPromise) => {
		let stdout = "";
		let stderr = "";
		const child = spawn(spec.command, spec.args, {
			cwd: options.cwd,
			env,
			shell: spec.shell,
			stdio: [
				"ignore",
				"pipe",
				"pipe"
			]
		});
		child.stdout?.setEncoding("utf8");
		child.stdout?.on("data", (chunk) => {
			if (options.captureStdout) stdout += chunk;
			else process.stdout.write(redactSecrets(chunk, env));
		});
		child.stderr?.setEncoding("utf8");
		child.stderr?.on("data", (chunk) => {
			if (options.captureStdout) stderr += chunk;
			else process.stderr.write(redactSecrets(chunk, env));
		});
		child.on("error", (error) => {
			rejectPromise(new PagesError({
				code: "COMMAND_SPAWN_FAILED",
				stage: options.stage,
				message: `Failed to start command "${safeDisplay}": ${redactSecrets(error.message, env)}`,
				remediation: "Ensure the required runtime and package manager are installed on PATH.",
				cause: error
			}));
		});
		child.on("close", (code, signal) => {
			if (signal) {
				rejectPromise(new PagesError({
					code: "COMMAND_TERMINATED",
					stage: options.stage,
					message: `Command "${safeDisplay}" was terminated by signal ${signal}.`
				}));
				return;
			}
			resolvePromise({
				exitCode: code ?? 1,
				stdout: redactSecrets(stdout, env),
				stderr: redactSecrets(stderr, env)
			});
		});
	});
}
async function runCommandOrThrow(options) {
	const result = await runCommand(options);
	if (result.exitCode !== 0) {
		const safeDisplay = redactSecrets(options.displayCommand, options.env ?? process.env);
		throw new PagesError({
			code: "COMMAND_FAILED",
			stage: options.stage,
			message: `Command "${safeDisplay}" failed with exit code ${result.exitCode}.`,
			remediation: options.stage === "install" ? "Fix the dependency installation error or ensure the lockfile matches package.json. No fallback package manager was attempted." : "Fix the build error reported above. No alternative build command was attempted."
		});
	}
	return result;
}
// src/pages/cache.ts
function hashLockfile(lockfilePath) {
	const content = readFileSync(lockfilePath);
	return createHash("sha256").update(content).digest("hex");
}
function buildCacheKeys(pm, lockfilePath, nodeVersion = process.versions.node, platform = process.platform, arch = process.arch) {
	const nodeMajor = nodeVersion.replace(/^v/, "").split(".")[0] || "unknown";
	const lockHash = hashLockfile(lockfilePath);
	const prefix = `area44-pages-${platform}-${arch}-${pm}-node${nodeMajor}`;
	return {
		key: `${prefix}-${lockHash}`,
		restoreKeys: [`${prefix}-`, `area44-pages-${platform}-${arch}-${pm}-`]
	};
}
// src/installation/dependencies.ts
const INSTALL_SHORTHANDS = /* @__PURE__ */ new Map([
	["pnpm install", "pnpm"],
	["npm ci", "npm"],
	["yarn install", "yarn"],
	["bun install", "bun"]
]);
function resolveInstallShorthand(command) {
	return INSTALL_SHORTHANDS.get(command.trim().replace(/\s+/g, " ")) ?? null;
}
function buildImmutableArgs(pm, yarnGeneration) {
	switch (pm) {
		case "pnpm": return {
			executable: "pnpm",
			args: ["install", "--frozen-lockfile"],
			display: "pnpm install --frozen-lockfile"
		};
		case "npm": return {
			executable: "npm",
			args: ["ci"],
			display: "npm ci"
		};
		case "yarn":
			if (yarnGeneration === "berry") return {
				executable: "yarn",
				args: ["install", "--immutable"],
				display: "yarn install --immutable"
			};
			return {
				executable: "yarn",
				args: ["install", "--frozen-lockfile"],
				display: "yarn install --frozen-lockfile"
			};
		case "bun": return {
			executable: "bun",
			args: ["install", "--frozen-lockfile"],
			display: "bun install --frozen-lockfile"
		};
	}
}
function resolveInstallPlan(context, detection, installCommandInput) {
	const normalized = installCommandInput.trim();
	const cwd = context.projectDir;
	if (normalized.toLowerCase() !== "auto") {
		const shorthandPm = resolveInstallShorthand(normalized);
		if (shorthandPm === null) return {
			mode: "custom",
			packageManager: detection.packageManager,
			displayCommand: normalized,
			shellCommand: normalized,
			cwd,
			usesImmutableFlag: false
		};
		if (shorthandPm !== detection.packageManager) throw new PagesError({
			code: "INSTALL_SHORTHAND_MISMATCH",
			stage: "install",
			message: `install-command "${normalized}" targets ${shorthandPm}, but detected package manager is ${detection.packageManager}.`,
			remediation: `Use the matching install shorthand for ${detection.packageManager}, set package-manager: ${shorthandPm}, or leave install-command as "auto".`
		});
		if (!detection.lockfilePath) throw new PagesError({
			code: "LOCKFILE_MISSING",
			stage: "install",
			message: `Immutable install "${normalized}" requires a lockfile for ${shorthandPm}, but none was found in the project or workspace root.`,
			remediation: `Commit a lockfile for ${shorthandPm} or provide an explicit custom install-command if lockfile-free install is intended.`
		});
		const immutable = buildImmutableArgs(shorthandPm, detection.yarnGeneration);
		return {
			mode: "shorthand",
			packageManager: shorthandPm,
			displayCommand: immutable.display,
			executable: immutable.executable,
			args: immutable.args,
			cwd,
			usesImmutableFlag: true
		};
	}
	if (!detection.lockfilePath) throw new PagesError({
		code: "LOCKFILE_MISSING",
		stage: "install",
		message: `No lockfile found for ${detection.packageManager}; refusing to run a non-reproducible install automatically.`,
		remediation: `Commit the lockfile for ${detection.packageManager}, or explicitly provide a custom install-command.`
	});
	const immutable = buildImmutableArgs(detection.packageManager, detection.yarnGeneration);
	return {
		mode: "auto",
		packageManager: detection.packageManager,
		displayCommand: immutable.display,
		executable: immutable.executable,
		args: immutable.args,
		cwd,
		usesImmutableFlag: true
	};
}
// src/install/installer.ts
async function runInstall(plan, logger, env = process.env) {
	logger.group(`Installing dependencies (${plan.packageManager})`);
	try {
		if (plan.mode === "custom") logger.info("Running custom install-command in shell. Custom commands execute repository/workflow-supplied shell code.");
		else logger.info(`Running: ${plan.displayCommand}`);
		await runCommandOrThrow({
			cwd: plan.cwd,
			env,
			stage: "install",
			displayCommand: plan.displayCommand,
			...plan.executable !== void 0 ? { executable: plan.executable } : {},
			...plan.args !== void 0 ? { args: plan.args } : {},
			...plan.shellCommand !== void 0 ? { shellCommand: plan.shellCommand } : {}
		});
	} finally {
		logger.endGroup();
	}
}
// src/adapters/custom.ts
function createCustomMatch(reason) {
	return {
		id: "custom",
		confidence: "high",
		defaultBuildCommand: null,
		defaultOutputDir: null,
		supported: true,
		reason
	};
}
// src/adapters/types.ts
function hasDependency(context, pkgName) {
	const pkg = context.packageJson;
	if (!pkg) return false;
	return Boolean(pkg.dependencies?.[pkgName] || pkg.devDependencies?.[pkgName] || pkg.peerDependencies?.[pkgName]);
}
function findConfigFile(context, candidates) {
	for (const name of candidates) {
		const full = join(context.projectDir, name);
		if (existsSync(full)) return full;
	}
	return null;
}
function readTextSafe(filePath) {
	try {
		return readFileSync(filePath, "utf8");
	} catch {
		return null;
	}
}
function matchQuotedProperty(content, key) {
	const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	return new RegExp(`(?:^|[,{\\s])['"]?${escaped}['"]?\\s*:\\s*['"]([^'"]+)['"]`, "m").exec(content)?.[1] ?? null;
}
function sanitizeStaticOutputDir(candidate) {
	if (!candidate) return null;
	const trimmed = candidate.trim().replace(/^\.\//, "");
	if (trimmed === "" || trimmed === "." || trimmed.includes("..") || trimmed.startsWith("/")) return null;
	return trimmed;
}
// src/adapters/angular.ts
function resolveAngularOutputPath(outputPath, builder, projectName) {
	if (typeof outputPath === "string") {
		const cleaned = sanitizeStaticOutputDir(outputPath);
		if (cleaned) {
			if (builder === "@angular/build:application" || builder === "@angular-devkit/build-angular:application") return `${cleaned}/browser`;
			return cleaned;
		}
	}
	if (outputPath && typeof outputPath === "object") {
		const base = sanitizeStaticOutputDir(outputPath.base ?? null) ?? `dist/${projectName}`;
		const browser = outputPath.browser !== void 0 ? sanitizeStaticOutputDir(outputPath.browser) : "browser";
		return browser ? `${base}/${browser}` : base;
	}
	if (builder === "@angular/build:application" || builder === "@angular-devkit/build-angular:application") return `dist/${projectName}/browser`;
	return `dist/${projectName}`;
}
const angularAdapter = {
	id: "angular",
	detect(context) {
		const hasAngular = hasDependency(context, "@angular/core");
		const configPath = findConfigFile(context, ["angular.json"]);
		if (!hasAngular || !configPath) return null;
		const raw = readTextSafe(configPath);
		if (!raw) return null;
		let config;
		try {
			config = JSON.parse(raw);
		} catch {
			return {
				id: "angular",
				confidence: "low",
				defaultBuildCommand: null,
				defaultOutputDir: null,
				supported: false,
				reason: "Detected angular.json but failed to parse JSON.",
				unsupportedReason: `Could not parse ${join(context.relativeWorkingDirectory, "angular.json")}.`,
				remediation: "Fix JSON syntax errors in angular.json or set build-command and output-dir explicitly."
			};
		}
		const projectEntries = Object.entries(config.projects ?? {}).filter(([, proj]) => !proj.projectType || proj.projectType === "application");
		if (projectEntries.length === 0) return null;
		let selected;
		if (config.defaultProject && config.projects?.[config.defaultProject]) selected = [config.defaultProject, config.projects[config.defaultProject]];
		else if (projectEntries.length === 1) selected = projectEntries[0];
		else return {
			id: "angular",
			confidence: "medium",
			defaultBuildCommand: null,
			defaultOutputDir: null,
			supported: false,
			reason: "Multiple Angular application projects found in angular.json.",
			unsupportedReason: "Cannot safely choose among multiple Angular applications without explicit configuration.",
			remediation: "Set build-command and output-dir explicitly for the target Angular application."
		};
		if (!selected) return null;
		const [projectName, project] = selected;
		const buildTarget = project.architect?.build;
		const options = buildTarget?.options;
		if (options?.outputMode === "server" || options?.ssr) return {
			id: "angular",
			confidence: "high",
			defaultBuildCommand: null,
			defaultOutputDir: null,
			supported: false,
			reason: "Detected Angular SSR configuration in angular.json.",
			unsupportedReason: "Angular SSR/server output mode is not supported for static-only builds.",
			remediation: "Configure static prerendering/browser-only output in angular.json (remove ssr/server outputMode)."
		};
		return {
			id: "angular",
			confidence: "high",
			defaultBuildCommand: "ng build",
			defaultOutputDir: resolveAngularOutputPath(options?.outputPath, buildTarget?.builder, projectName),
			supported: true,
			reason: `Detected Angular application "${projectName}" in angular.json.`
		};
	}
};
// src/adapters/astro.ts
const ASTRO_CONFIGS = [
	"astro.config.mjs",
	"astro.config.ts",
	"astro.config.js",
	"astro.config.cjs"
];
const astroAdapter = {
	id: "astro",
	detect(context) {
		const hasAstro = hasDependency(context, "astro");
		const configPath = findConfigFile(context, ASTRO_CONFIGS);
		if (!hasAstro && !configPath) return null;
		if (!hasAstro || !configPath) return {
			id: "astro",
			confidence: "low",
			defaultBuildCommand: null,
			defaultOutputDir: null,
			supported: false,
			reason: "Partial Astro project detected (missing either astro dependency or config file).",
			unsupportedReason: "Cannot confirm Astro static output mode without both dependency and astro.config.*.",
			remediation: "Install astro and commit astro.config.mjs, or specify build-command and output-dir explicitly."
		};
		const content = readTextSafe(configPath) ?? "";
		if (matchQuotedProperty(content, "output") === "server") return {
			id: "astro",
			confidence: "high",
			defaultBuildCommand: null,
			defaultOutputDir: null,
			supported: false,
			reason: "Detected Astro with output: 'server'.",
			unsupportedReason: "Astro server-rendered output (output: 'server') cannot be hosted as a static website.",
			remediation: "Configure output: 'static' (or remove the server adapter) in astro.config.* for static builds."
		};
		return {
			id: "astro",
			confidence: "high",
			defaultBuildCommand: "astro build",
			defaultOutputDir: sanitizeStaticOutputDir(matchQuotedProperty(content, "outDir")) ?? "dist",
			supported: true,
			reason: "Detected Astro static project configuration."
		};
	}
};
// src/adapters/next.ts
const NEXT_CONFIGS = [
	"next.config.ts",
	"next.config.mjs",
	"next.config.js",
	"next.config.cjs"
];
const nextAdapter = {
	id: "next",
	detect(context) {
		const hasNext = hasDependency(context, "next");
		const configPath = findConfigFile(context, NEXT_CONFIGS);
		if (!hasNext) return null;
		if (!configPath) return {
			id: "next",
			confidence: "high",
			defaultBuildCommand: null,
			defaultOutputDir: null,
			supported: false,
			reason: "Detected Next.js without a next.config.* enabling static export.",
			unsupportedReason: "Next.js defaults to server-rendered output. Static hosting requires `output: 'export'` in next.config.*.",
			remediation: "Add `output: 'export'` to next.config.mjs/ts (and disable server-only features), or specify build-command and output-dir explicitly."
		};
		const content = readTextSafe(configPath) ?? "";
		const outputMode = matchQuotedProperty(content, "output");
		if (outputMode !== "export") return {
			id: "next",
			confidence: "high",
			defaultBuildCommand: null,
			defaultOutputDir: null,
			supported: false,
			reason: outputMode ? `Detected Next.js with output: '${outputMode}'.` : "Detected Next.js without output: 'export'.",
			unsupportedReason: outputMode ? `Next.js output mode "${outputMode}" is not a static export and cannot be hosted as static files.` : "Next.js is not configured with `output: 'export'`; server-rendered output is unsupported.",
			remediation: "Set `output: 'export'` in next.config.* to produce static HTML/CSS/JS output in `out/`."
		};
		return {
			id: "next",
			confidence: "high",
			defaultBuildCommand: "next build",
			defaultOutputDir: sanitizeStaticOutputDir(matchQuotedProperty(content, "distDir")) ?? "out",
			supported: true,
			reason: "Detected Next.js configured with static export (`output: 'export'`)."
		};
	}
};
// src/adapters/nuxt.ts
const NUXT_CONFIGS = [
	"nuxt.config.ts",
	"nuxt.config.js",
	"nuxt.config.mjs",
	"nuxt.config.cjs"
];
const SERVER_PRESETS = /* @__PURE__ */ new Set([
	"node-server",
	"node",
	"bun",
	"deno-server",
	"aws-lambda",
	"vercel",
	"netlify"
]);
const nuxtAdapter = {
	id: "nuxt",
	detect(context) {
		const hasNuxt = hasDependency(context, "nuxt");
		const configPath = findConfigFile(context, NUXT_CONFIGS);
		if (!hasNuxt || !configPath) return null;
		const preset = matchQuotedProperty(readTextSafe(configPath) ?? "", "preset");
		if (preset && SERVER_PRESETS.has(preset)) return {
			id: "nuxt",
			confidence: "high",
			defaultBuildCommand: null,
			defaultOutputDir: null,
			supported: false,
			reason: `Detected Nuxt configured with server preset "${preset}".`,
			unsupportedReason: `Nuxt Nitro preset "${preset}" produces server output rather than a static website.`,
			remediation: "Configure a static build (e.g. `nuxt generate` and preset 'static' or remove the server preset) for static hosting."
		};
		return {
			id: "nuxt",
			confidence: "high",
			defaultBuildCommand: "nuxt generate",
			defaultOutputDir: ".output/public",
			supported: true,
			reason: "Detected Nuxt project; using static generation (`nuxt generate`)."
		};
	}
};
// src/adapters/static.ts
const STATIC_CANDIDATE_DIRS = [
	"public",
	"site",
	"dist",
	"build",
	"out",
	"docs"
];
const staticAdapter = {
	id: "static",
	detect(context) {
		if (context.packageJson?.scripts?.build) return null;
		const matches = STATIC_CANDIDATE_DIRS.filter((dirName) => {
			const full = join(context.projectDir, dirName);
			if (!existsSync(full)) return false;
			if (!statSync(full).isDirectory()) return false;
			return existsSync(join(full, "index.html"));
		});
		if (matches.length === 1) return {
			id: "static",
			confidence: "medium",
			defaultBuildCommand: null,
			defaultOutputDir: matches[0],
			supported: true,
			reason: `Detected plain static site directory "${matches[0]}" containing index.html.`
		};
		if (matches.length > 1) return {
			id: "static",
			confidence: "low",
			defaultBuildCommand: null,
			defaultOutputDir: null,
			supported: false,
			reason: `Multiple static candidate directories found: ${matches.join(", ")}.`,
			unsupportedReason: "Cannot choose among multiple static directories containing index.html without explicit output-dir.",
			remediation: `Set output-dir explicitly to one of: ${matches.join(", ")}.`
		};
		return null;
	}
};
// src/adapters/sveltekit.ts
const SVELTE_CONFIGS = [
	"svelte.config.js",
	"svelte.config.ts",
	"svelte.config.mjs",
	"svelte.config.cjs"
];
const NON_STATIC_ADAPTERS = [
	"@sveltejs/adapter-node",
	"@sveltejs/adapter-auto",
	"@sveltejs/adapter-vercel",
	"@sveltejs/adapter-netlify",
	"@sveltejs/adapter-cloudflare",
	"@sveltejs/adapter-cloudflare-workers"
];
const sveltekitAdapter = {
	id: "sveltekit",
	detect(context) {
		const hasKit = hasDependency(context, "@sveltejs/kit");
		const configPath = findConfigFile(context, SVELTE_CONFIGS);
		if (!hasKit || !configPath) return null;
		const content = readTextSafe(configPath) ?? "";
		const hasStaticAdapterDep = hasDependency(context, "@sveltejs/adapter-static");
		const importsStaticAdapter = content.includes("@sveltejs/adapter-static");
		const nonStaticInConfig = NON_STATIC_ADAPTERS.find((pkg) => content.includes(pkg));
		if (nonStaticInConfig || !hasStaticAdapterDep || !importsStaticAdapter) return {
			id: "sveltekit",
			confidence: "high",
			defaultBuildCommand: null,
			defaultOutputDir: null,
			supported: false,
			reason: nonStaticInConfig ? `Detected SvelteKit using non-static adapter "${nonStaticInConfig}".` : "Detected SvelteKit without @sveltejs/adapter-static configured.",
			unsupportedReason: "SvelteKit requires @sveltejs/adapter-static for static website output. Server/auto adapters are not supported.",
			remediation: "Install and configure @sveltejs/adapter-static in svelte.config.js with prerendering enabled."
		};
		return {
			id: "sveltekit",
			confidence: "high",
			defaultBuildCommand: "vite build",
			defaultOutputDir: sanitizeStaticOutputDir(matchQuotedProperty(content, "pages")) ?? "build",
			supported: true,
			reason: "Detected SvelteKit configured with @sveltejs/adapter-static."
		};
	}
};
// src/adapters/vite.ts
const VITE_CONFIGS = [
	"vite.config.ts",
	"vite.config.mts",
	"vite.config.cts",
	"vite.config.js",
	"vite.config.mjs",
	"vite.config.cjs"
];
// src/detection/framework.ts
const ORDERED_ADAPTERS = [
	sveltekitAdapter,
	astroAdapter,
	angularAdapter,
	nuxtAdapter,
	nextAdapter,
	{
		id: "vite",
		detect(context) {
			const hasVite = hasDependency(context, "vite");
			const configPath = findConfigFile(context, VITE_CONFIGS);
			if (!hasVite || !configPath) {
				if (hasVite && !configPath && context.configFiles.includes("index.html")) return {
					id: "vite",
					confidence: "medium",
					defaultBuildCommand: "vite build",
					defaultOutputDir: "dist",
					supported: true,
					reason: "Detected vite dependency with index.html."
				};
				return null;
			}
			return {
				id: "vite",
				confidence: "high",
				defaultBuildCommand: "vite build",
				defaultOutputDir: sanitizeStaticOutputDir(matchQuotedProperty(readTextSafe(configPath) ?? "", "outDir")) ?? "dist",
				supported: true,
				reason: "Detected vite dependency and Vite configuration file."
			};
		}
	},
	staticAdapter
];
const CONFIDENCE_RANK = {
	high: 3,
	medium: 2,
	low: 1
};
function detectFrameworks(context) {
	const matches = [];
	for (const adapter of ORDERED_ADAPTERS) {
		const result = adapter.detect(context);
		if (result) matches.push(result);
	}
	return matches;
}
function detectPrimaryFramework(context) {
	const matches = detectFrameworks(context);
	if (matches.length === 0) return null;
	let best = matches[0];
	for (let i = 1; i < matches.length; i++) {
		const candidate = matches[i];
		if (CONFIDENCE_RANK[candidate.confidence] > CONFIDENCE_RANK[best.confidence]) best = candidate;
	}
	return best;
}
// src/build/command.ts
function buildScriptInvocation(pm, scriptName) {
	switch (pm) {
		case "pnpm": return {
			executable: "pnpm",
			args: ["run", scriptName],
			display: `pnpm run ${scriptName}`
		};
		case "npm": return {
			executable: "npm",
			args: ["run", scriptName],
			display: `npm run ${scriptName}`
		};
		case "yarn": return {
			executable: "yarn",
			args: ["run", scriptName],
			display: `yarn run ${scriptName}`
		};
		case "bun": return {
			executable: "bun",
			args: ["run", scriptName],
			display: `bun run ${scriptName}`
		};
	}
	throw new PagesError({
		code: "INTERNAL_COMMAND_SPEC",
		stage: "build-resolution",
		message: `Unknown package manager "${pm}".`
	});
}
function buildExecInvocation(pm, commandLine) {
	const parts = commandLine.trim().split(/\s+/);
	switch (pm) {
		case "pnpm": return {
			executable: "pnpm",
			args: ["exec", ...parts],
			display: `pnpm exec ${parts.join(" ")}`
		};
		case "npm": return {
			executable: "npm",
			args: [
				"exec",
				"--",
				...parts
			],
			display: `npm exec -- ${parts.join(" ")}`
		};
		case "yarn": return {
			executable: "yarn",
			args: parts,
			display: `yarn ${parts.join(" ")}`
		};
		case "bun": return {
			executable: "bunx",
			args: parts,
			display: `bunx ${parts.join(" ")}`
		};
	}
	throw new PagesError({
		code: "INTERNAL_COMMAND_SPEC",
		stage: "build-resolution",
		message: `Unknown package manager "${pm}".`
	});
}
function throwIfUnsupportedFramework(framework) {
	if (!framework || framework.supported) return;
	throw new PagesError({
		code: "UNSUPPORTED_FRAMEWORK_MODE",
		stage: "build-resolution",
		message: framework.unsupportedReason ?? framework.reason,
		...framework.remediation !== void 0 ? { remediation: framework.remediation } : {}
	});
}
function resolveBuildPlan(context, packageManager, buildCommandInput, outputDirInput) {
	const normalizedCommand = buildCommandInput.trim();
	const detectedFramework = detectPrimaryFramework(context);
	if (normalizedCommand.toLowerCase() !== "auto") return {
		source: "explicit",
		framework: (detectedFramework && detectedFramework.supported ? detectedFramework : createCustomMatch("Using explicit build-command.")).id,
		requiresExecution: true,
		displayCommand: normalizedCommand,
		shellCommand: normalizedCommand,
		cwd: context.projectDir,
		defaultOutputDir: detectedFramework && detectedFramework.supported ? detectedFramework.defaultOutputDir : null,
		notes: ["Running explicit build-command in shell. Custom commands execute workflow/repository-supplied shell code."]
	};
	if (detectedFramework && !detectedFramework.supported && detectedFramework.id !== "static") throwIfUnsupportedFramework(detectedFramework);
	const buildScript = context.packageJson?.scripts?.build;
	if (typeof buildScript === "string" && buildScript.trim() !== "") {
		if (!packageManager) throw new PagesError({
			code: "PACKAGE_MANAGER_REQUIRED",
			stage: "build-resolution",
			message: "A package manager is required to run package.json scripts.build.",
			remediation: "Commit a lockfile, declare packageManager in package.json, or set package-manager explicitly."
		});
		const invocation = buildScriptInvocation(packageManager, "build");
		return {
			source: "package-script",
			framework: detectedFramework?.supported ? detectedFramework.id : "custom",
			requiresExecution: true,
			displayCommand: invocation.display,
			executable: invocation.executable,
			args: invocation.args,
			cwd: context.projectDir,
			defaultOutputDir: detectedFramework && detectedFramework.supported ? detectedFramework.defaultOutputDir : null,
			notes: detectedFramework?.supported ? [`Detected ${detectedFramework.id}; using package.json scripts.build.`] : ["Using package.json scripts.build."]
		};
	}
	if (detectedFramework && detectedFramework.supported && detectedFramework.defaultBuildCommand) {
		if (!packageManager) throw new PagesError({
			code: "PACKAGE_MANAGER_REQUIRED",
			stage: "build-resolution",
			message: `A package manager is required to run default ${detectedFramework.id} build command.`,
			remediation: "Commit a lockfile, declare packageManager in package.json, or set package-manager explicitly."
		});
		const invocation = buildExecInvocation(packageManager, detectedFramework.defaultBuildCommand);
		return {
			source: "framework-adapter",
			framework: detectedFramework.id,
			requiresExecution: true,
			displayCommand: invocation.display,
			executable: invocation.executable,
			args: invocation.args,
			cwd: context.projectDir,
			defaultOutputDir: detectedFramework.defaultOutputDir,
			notes: [detectedFramework.reason]
		};
	}
	if (detectedFramework?.id === "static") {
		if (detectedFramework.supported && detectedFramework.defaultOutputDir) return {
			source: "static-no-build",
			framework: "static",
			requiresExecution: false,
			displayCommand: "(no build step - plain static site)",
			cwd: context.projectDir,
			defaultOutputDir: detectedFramework.defaultOutputDir,
			notes: [detectedFramework.reason]
		};
		if (outputDirInput.trim().toLowerCase() !== "auto") return {
			source: "static-no-build",
			framework: "static",
			requiresExecution: false,
			displayCommand: "(no build step - explicit static output-dir)",
			cwd: context.projectDir,
			defaultOutputDir: null,
			notes: ["Using explicit output-dir for plain static site with no build script."]
		};
		throwIfUnsupportedFramework(detectedFramework);
	}
	if (!context.packageJson && outputDirInput.trim().toLowerCase() !== "auto") return {
		source: "static-no-build",
		framework: "static",
		requiresExecution: false,
		displayCommand: "(no build step - explicit static output-dir)",
		cwd: context.projectDir,
		defaultOutputDir: null,
		notes: ["No package.json or build-command found; validating explicit output-dir directly."]
	};
	throw new PagesError({
		code: "BUILD_STRATEGY_NOT_FOUND",
		stage: "build-resolution",
		message: "Could not determine how to build this project. No build-command, package.json scripts.build, supported framework adapter, or unambiguous static directory was found.",
		remediation: "Set build-command and/or output-dir explicitly in your workflow, or add a scripts.build entry to package.json."
	});
}
async function runBuild(plan, logger, env = process.env) {
	logger.group(`Building site (${plan.source})`);
	try {
		for (const note of plan.notes) logger.info(note);
		if (!plan.requiresExecution) {
			logger.info("Skipping build execution for static site.");
			return;
		}
		logger.info(`Running: ${plan.displayCommand}`);
		await runCommandOrThrow({
			cwd: plan.cwd,
			env,
			stage: "build",
			displayCommand: plan.displayCommand,
			...plan.executable !== void 0 ? { executable: plan.executable } : {},
			...plan.args !== void 0 ? { args: plan.args } : {},
			...plan.shellCommand !== void 0 ? { shellCommand: plan.shellCommand } : {}
		});
	} finally {
		logger.endGroup();
	}
}
// src/pages/output-validation.ts
function resolveExpectedOutputDir(outputDirInput, buildPlan) {
	const normalized = outputDirInput.trim();
	if (normalized.toLowerCase() !== "auto") return normalized;
	if (buildPlan.defaultOutputDir) return buildPlan.defaultOutputDir;
	throw new PagesError({
		code: "OUTPUT_DIR_UNRESOLVED",
		stage: "output-validation",
		message: "Could not determine the static output directory automatically for this build strategy.",
		remediation: "Set the output-dir input explicitly (for example, dist, build, or out)."
	});
}
function inspectDirectoryEntries(currentDir, rootOutputRealPath, workspaceRoot) {
	let fileCount = 0;
	const symlinkWarnings = [];
	for (const entry of readdirSync(currentDir)) {
		const fullPath = join(currentDir, entry);
		const lstat = lstatSync(fullPath);
		if (lstat.isSymbolicLink()) {
			let targetReal;
			try {
				targetReal = realpathSync(fullPath);
			} catch (error) {
				throw new PagesError({
					code: "OUTPUT_BROKEN_SYMLINK",
					stage: "output-validation",
					message: `Output directory contains a broken symlink: ${toPosixPath(relative(rootOutputRealPath, fullPath))}`,
					remediation: "Remove broken symlinks from the static build output.",
					cause: error
				});
			}
			if (!isSameOrInside(targetReal, rootOutputRealPath) || !isSameOrInside(targetReal, workspaceRoot)) throw new PagesError({
				code: "OUTPUT_SYMLINK_ESCAPE",
				stage: "output-validation",
				message: `Output directory contains a symlink escaping the output boundary: ${toPosixPath(relative(rootOutputRealPath, fullPath))}`,
				remediation: "Copy required assets into the output directory instead of symlinking outside it."
			});
			const targetStat = statSync(targetReal);
			if (targetStat.isFile()) fileCount += 1;
			else if (targetStat.isDirectory()) symlinkWarnings.push(`Output contains symlinked directory "${toPosixPath(relative(rootOutputRealPath, fullPath))}" pointing inside the output directory.`);
			continue;
		}
		if (lstat.isDirectory()) {
			const nested = inspectDirectoryEntries(fullPath, rootOutputRealPath, workspaceRoot);
			fileCount += nested.fileCount;
			symlinkWarnings.push(...nested.symlinkWarnings);
		} else if (lstat.isFile()) fileCount += 1;
	}
	return {
		fileCount,
		symlinkWarnings
	};
}
function validateOutputDirectory(context, outputDirValue) {
	const candidate = resolveWithinBoundary(context.projectDir, outputDirValue, context.workspaceRoot, "output-validation", "output-dir");
	if (candidate === context.workspaceRoot) throw new PagesError({
		code: "OUTPUT_DIR_UNSAFE",
		stage: "output-validation",
		message: "output-dir cannot be the repository/workspace root.",
		remediation: "Build static files into a dedicated subdirectory such as dist, build, or out."
	});
	if (containsPathSegment(candidate, context.workspaceRoot, ".git")) throw new PagesError({
		code: "OUTPUT_DIR_UNSAFE",
		stage: "output-validation",
		message: "output-dir cannot be or reside inside .git.",
		remediation: "Choose a dedicated static output subdirectory such as dist, build, or out."
	});
	if (containsPathSegment(candidate, context.workspaceRoot, "node_modules")) throw new PagesError({
		code: "OUTPUT_DIR_UNSAFE",
		stage: "output-validation",
		message: "output-dir cannot be or reside inside node_modules.",
		remediation: "Choose a dedicated static output subdirectory such as dist, build, or out."
	});
	if (!existsSync(candidate)) throw new PagesError({
		code: "OUTPUT_DIR_MISSING",
		stage: "output-validation",
		message: `Output directory does not exist: ${outputDirValue} (resolved to ${candidate})`,
		remediation: "Verify the build writes static files to this directory, or set output-dir to the actual build output path."
	});
	let resolvedReal;
	try {
		resolvedReal = realpathSync(candidate);
	} catch (error) {
		throw new PagesError({
			code: "OUTPUT_DIR_MISSING",
			stage: "output-validation",
			message: `Output directory could not be resolved: ${outputDirValue}`,
			remediation: "Ensure the output directory exists and does not contain broken symlinks.",
			cause: error
		});
	}
	if (!isSameOrInside(resolvedReal, context.workspaceRoot)) throw new PagesError({
		code: "OUTPUT_SYMLINK_ESCAPE",
		stage: "output-validation",
		message: `output-dir "${outputDirValue}" resolves outside the workspace root via symlink.`,
		remediation: "Output must be a real directory inside the repository workspace."
	});
	if (resolvedReal === context.workspaceRoot) throw new PagesError({
		code: "OUTPUT_DIR_UNSAFE",
		stage: "output-validation",
		message: "output-dir resolves to the repository/workspace root.",
		remediation: "Build static files into a dedicated subdirectory such as dist, build, or out."
	});
	if (containsPathSegment(resolvedReal, context.workspaceRoot, ".git")) throw new PagesError({
		code: "OUTPUT_DIR_UNSAFE",
		stage: "output-validation",
		message: "output-dir resolves inside .git.",
		remediation: "Choose a dedicated static output subdirectory such as dist, build, or out."
	});
	if (containsPathSegment(resolvedReal, context.workspaceRoot, "node_modules")) throw new PagesError({
		code: "OUTPUT_DIR_UNSAFE",
		stage: "output-validation",
		message: "output-dir resolves inside node_modules.",
		remediation: "Choose a dedicated static output subdirectory such as dist, build, or out."
	});
	if (!statSync(resolvedReal).isDirectory()) throw new PagesError({
		code: "OUTPUT_DIR_NOT_DIRECTORY",
		stage: "output-validation",
		message: `output-dir is not a directory: ${outputDirValue}`,
		remediation: "Point output-dir to the directory containing built static files, not a single file."
	});
	const inspection = inspectDirectoryEntries(resolvedReal, resolvedReal, context.workspaceRoot);
	if (inspection.fileCount === 0) throw new PagesError({
		code: "OUTPUT_DIR_EMPTY",
		stage: "output-validation",
		message: `Output directory is empty: ${outputDirValue}`,
		remediation: "Ensure your build generates at least one publishable static file."
	});
	const warnings = [...inspection.symlinkWarnings];
	const hasIndexHtml = existsSync(join(resolvedReal, "index.html"));
	if (!hasIndexHtml) warnings.push(`No index.html found at the root of "${toPosixPath(relative(context.workspaceRoot, resolvedReal))}". Verify this is intentional for your static site.`);
	return {
		resolvedPath: resolvedReal,
		relativeToWorkspace: toPosixPath(relative(context.workspaceRoot, resolve(resolvedReal))),
		relativeToProject: toPosixPath(relative(context.projectDir, resolve(resolvedReal))),
		fileCount: inspection.fileCount,
		hasIndexHtml,
		warnings
	};
}
// src/index.ts
function tryDetectPackageManager(inputs, context) {
	if (!(hasProjectDependencies(context) || inputs.packageManager !== "auto" || inputs.installCommand.toLowerCase() !== "auto")) return null;
	return detectPackageManager(context, inputs.packageManager);
}
async function main(env = process.env) {
	const logger = createLogger(env);
	const phase = parsePhase(env);
	const inputs = parseInputs(env);
	const context = resolveProjectContext(inputs, env);
	const runtimeDetection = detectRuntime(context, inputs.runtime, inputs.nodeVersion);
	const pmDetection = tryDetectPackageManager(inputs, context);
	if (runtimeDetection.runtime === "bun" && pmDetection?.packageManager !== "bun" && pmDetection !== null) logger.warn(`Runtime is Bun but package manager is ${pmDetection.packageManager}. Bun will be used as runtime only.`);
	if (pmDetection?.warning) logger.warn(pmDetection.warning);
	const pagesEnv = readPagesEnv(env);
	if (phase === "detect") {
		const needsInstall = pmDetection ? inputs.installCommand.toLowerCase() !== "auto" || hasProjectDependencies(context) : false;
		const cacheOutputs = {};
		if (needsInstall && pmDetection && pmDetection.lockfilePath) {
			const keys = buildCacheKeys(pmDetection.packageManager, pmDetection.lockfilePath, runtimeDetection.runtime === "node" ? runtimeDetection.version ?? process.versions.node : process.versions.node);
			cacheOutputs["cache-key"] = keys.key;
			cacheOutputs["cache-restore-keys"] = keys.restoreKeys.join("\n");
		}
		setOutputs({
			runtime: runtimeDetection.runtime,
			"runtime-version": runtimeDetection.version ?? "",
			"package-manager": pmDetection?.packageManager ?? "",
			"package-manager-version": pmDetection?.version ?? "",
			"should-cache": needsInstall && pmDetection ? "true" : "false",
			"working-directory": context.relativeWorkingDirectory,
			...cacheOutputs
		}, env);
		logger.info(`Detected: runtime="${runtimeDetection.runtime}@${runtimeDetection.version ?? "default"}", package-manager="${pmDetection?.packageManager ?? "none"}", working-directory="${context.relativeWorkingDirectory}"`);
		return;
	}
	exportPagesEnv(pagesEnv, env);
	if (pmDetection) {
		if (inputs.installCommand.toLowerCase() !== "auto" || hasProjectDependencies(context)) await runInstall(resolveInstallPlan(context, pmDetection, inputs.installCommand), logger, env);
	}
	const buildPlan = resolveBuildPlan(context, pmDetection?.packageManager ?? null, inputs.buildCommand, inputs.outputDir);
	await runBuild(buildPlan, logger, env);
	const validation = validateOutputDirectory(context, resolveExpectedOutputDir(inputs.outputDir, buildPlan));
	for (const warning of validation.warnings) logger.warn(warning);
	logger.info(`Validated static output "${validation.relativeToWorkspace}" (${validation.fileCount} files).`);
	setOutputs({
		"output-dir": validation.relativeToWorkspace,
		"package-manager": pmDetection?.packageManager ?? "",
		"node-version": runtimeDetection.runtime === "node" ? runtimeDetection.version ?? process.versions.node : process.versions.node,
		runtime: runtimeDetection.runtime,
		"runtime-version": runtimeDetection.version ?? process.versions.node
	}, env);
}
if ((() => {
	const entry = process.argv[1];
	if (!entry) return false;
	return resolve(entry) === fileURLToPath(import.meta.url);
})()) main().catch((error) => {
	const logger = createLogger(process.env);
	if (isPagesError(error)) logger.error(error.format());
	else if (error instanceof Error) logger.error(`Unexpected error: ${error.message}`);
	else logger.error("Unexpected non-error failure.");
	process.exitCode = 1;
});
export { main };
