/* Copyright (c) 2026-present AREA44. All rights reserved. */
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { appendFileSync, existsSync, lstatSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
// \0rolldown/runtime.js
var __commonJSMin = (cb, mod) => () => (mod || (cb((mod = { exports: {} }).exports, mod, mod.exports), cb = null), mod.exports);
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
		remediation: "Set package-manager to one of: auto, pnpm, npm, bun."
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
function hasWorkspaceMarker(dir) {
	if (existsSync(join(dir, "pnpm-workspace.yaml"))) return true;
	const pkg = readPackageJson(join(dir, "package.json"));
	if (!pkg) return false;
	if (Array.isArray(pkg.workspaces) && pkg.workspaces.length > 0) return true;
	if (pkg.workspaces && typeof pkg.workspaces === "object" && !Array.isArray(pkg.workspaces) && Array.isArray(pkg.workspaces.packages) && pkg.workspaces.packages.length > 0) return true;
	return false;
}
function globToRegex(pattern) {
	let regex = "";
	let i = 0;
	while (i < pattern.length) {
		const ch = pattern[i];
		if (ch === void 0) break;
		if (ch === "*" && i + 1 < pattern.length && pattern[i + 1] === "*") {
			regex += ".*";
			i += 2;
			if (i < pattern.length && pattern[i] === "/") i += 1;
		} else if (ch === "*") {
			regex += "[^/]*";
			i += 1;
		} else if (ch === "?") {
			regex += "[^/]";
			i += 1;
		} else if (".+^${}()|[]\\".includes(ch)) {
			regex += "\\" + ch;
			i += 1;
		} else {
			regex += ch;
			i += 1;
		}
	}
	return new RegExp("^" + regex + "$");
}
function getWorkspacePatterns(workspaceRoot) {
	const pnpmWorkspace = join(workspaceRoot, "pnpm-workspace.yaml");
	if (existsSync(pnpmWorkspace)) {
		const raw = readFileSync(pnpmWorkspace, "utf8");
		const patterns = [];
		if (raw.split("\n").some((line) => line.trimStart().startsWith("packages:"))) for (const line of raw.split("\n")) {
			const match = line.trim().match(/^-\s*(.+)$/);
			if (match) {
				let pattern = match[1].replace(/["']/g, "");
				let include = true;
				if (pattern.startsWith("!")) {
					pattern = pattern.slice(1);
					include = false;
				}
				patterns.push({
					pattern,
					include
				});
			}
		}
		if (patterns.length > 0) return patterns;
	}
	const pkg = readPackageJson(join(workspaceRoot, "package.json"));
	if (pkg) {
		if (Array.isArray(pkg.workspaces)) return pkg.workspaces.map((p) => ({
			pattern: p,
			include: true
		}));
		if (pkg.workspaces && typeof pkg.workspaces === "object" && !Array.isArray(pkg.workspaces) && Array.isArray(pkg.workspaces.packages)) return pkg.workspaces.packages.map((p) => ({
			pattern: p,
			include: true
		}));
	}
	return [];
}
function isPathInWorkspacePatterns(projectDir, workspaceRoot, patterns) {
	const rel = toPosixPath(resolve(projectDir)).replace(toPosixPath(resolve(workspaceRoot)) + "/", "").replace(/^\/?/, "");
	if (!rel || rel === ".") return false;
	let included = false;
	for (const { pattern, include } of patterns) if (globToRegex(pattern).test(rel)) included = include;
	return included;
}
function findNearestWorkspaceRoot(startDir, stopDir) {
	let current = resolve(startDir);
	const boundary = resolve(stopDir);
	while (isSameOrInside(current, boundary)) {
		if (hasWorkspaceMarker(current)) return current;
		if (current === boundary) break;
		const parent = dirname(current);
		if (parent === current) break;
		current = parent;
	}
	return null;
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
	const nearestWorkspaceRoot = findNearestWorkspaceRoot(projectDir, workspaceRoot);
	const isMonorepoPackage = nearestWorkspaceRoot !== null && nearestWorkspaceRoot !== projectDir && isPathInWorkspacePatterns(projectDir, nearestWorkspaceRoot, getWorkspacePatterns(nearestWorkspaceRoot));
	const packageJsonPathCandidate = join(projectDir, "package.json");
	const packageJson = readPackageJson(packageJsonPathCandidate);
	const packageJsonPath = packageJson !== null ? packageJsonPathCandidate : null;
	const workspaceRootPkgCandidate = join(isMonorepoPackage ? nearestWorkspaceRoot : workspaceRoot, "package.json");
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
		monorepoRoot: isMonorepoPackage ? nearestWorkspaceRoot : null,
		packageJsonPath,
		packageJson,
		workspaceRootPackageJsonPath,
		workspaceRootPackageJson,
		configFiles
	};
}
// src/detection/runtime.ts
const DEFAULT_NODE_VERSION = "lts/*";
function parseVersion(version) {
	if (version === "lts/*" || version === "lts") return null;
	const match = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(version.trim());
	if (!match) return null;
	return {
		major: Number.parseInt(match[1], 10),
		minor: match[2] ? Number.parseInt(match[2], 10) : 0,
		patch: match[3] ? Number.parseInt(match[3], 10) : 0
	};
}
function validateNodeVersion(version, configFile) {
	if (version === "lts/*" || version === "lts") return;
	if (!parseVersion(version)) throw new PagesError({
		code: "INVALID_NODE_VERSION",
		stage: "runtime",
		message: `Invalid Node.js version "${version}"${configFile ? ` in ${configFile}` : ""}.`,
		remediation: "Specify a valid Node.js version (e.g. 26, 26.0.0, or lts/*)."
	});
}
function validateBunVersion$1(version, configFile) {
	if (!parseVersion(version)) throw new PagesError({
		code: "INVALID_BUN_VERSION",
		stage: "runtime",
		message: `Invalid Bun version "${version}"${configFile ? ` in ${configFile}` : ""}.`,
		remediation: "Specify a valid Bun version (e.g. 1, 1.0.0)."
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
function extractEngineVersion(range) {
	const trimmed = range.trim();
	if (/^\d+(?:\.\d+){0,2}$/.test(trimmed)) return trimmed;
	return null;
}
function detectRuntime(context, explicitRuntime = "auto", explicitNodeVersion = null) {
	if (explicitRuntime !== "auto") {
		if (explicitRuntime === "bun") return {
			runtime: "bun",
			version: null,
			source: "explicit",
			configFile: null
		};
		const version = explicitNodeVersion ?? DEFAULT_NODE_VERSION;
		validateNodeVersion(version, null);
		return {
			runtime: "node",
			version,
			source: "explicit",
			configFile: null
		};
	}
	if (explicitNodeVersion && explicitNodeVersion !== "auto") {
		validateNodeVersion(explicitNodeVersion, "node-version input");
		return {
			runtime: "node",
			version: explicitNodeVersion,
			source: "explicit",
			configFile: null
		};
	}
	const projectDir = context.projectDir;
	const workspaceRoot = context.workspaceRoot;
	const isMono = context.isMonorepoPackage;
	const fallbackRoot = isMono ? context.monorepoRoot ?? workspaceRoot : workspaceRoot;
	const sources = [];
	const projectDevEngines = context.packageJson?.devEngines?.runtime;
	const rootDevEngines = context.isMonorepoPackage ? context.workspaceRootPackageJson?.devEngines?.runtime : void 0;
	const devEnginesRuntime = projectDevEngines ?? rootDevEngines;
	const devEnginesName = typeof devEnginesRuntime === "string" ? devEnginesRuntime : devEnginesRuntime?.name;
	const devEnginesVersion = typeof devEnginesRuntime === "string" ? null : devEnginesRuntime?.version ?? null;
	if (devEnginesName === "bun" || devEnginesName === "node") sources.push({
		file: "package.json (devEngines.runtime)",
		version: devEnginesVersion,
		runtime: devEnginesName
	});
	const nvmrc = readNvmrc(projectDir) ?? (isMono ? readNvmrc(fallbackRoot) : null);
	if (nvmrc) sources.push({
		file: ".nvmrc",
		version: nvmrc,
		runtime: "node"
	});
	const nodeVersionFile = readNodeVersionFile(projectDir) ?? (isMono ? readNodeVersionFile(fallbackRoot) : null);
	if (nodeVersionFile) sources.push({
		file: ".node-version",
		version: nodeVersionFile,
		runtime: "node"
	});
	const toolVersions = readToolVersions(projectDir) ?? (isMono ? readToolVersions(fallbackRoot) : null);
	if (toolVersions) sources.push({
		file: ".tool-versions",
		version: toolVersions,
		runtime: "node"
	});
	const voltaNode = context.packageJson?.volta?.node ?? (isMono ? context.workspaceRootPackageJson?.volta?.node : void 0);
	if (voltaNode) sources.push({
		file: "package.json (volta.node)",
		version: voltaNode,
		runtime: "node"
	});
	const enginesNodeRaw = context.packageJson?.engines?.node ?? (isMono ? context.workspaceRootPackageJson?.engines?.node : void 0);
	if (enginesNodeRaw) {
		const extracted = extractEngineVersion(enginesNodeRaw);
		if (extracted) sources.push({
			file: "package.json (engines.node)",
			version: extracted,
			runtime: "node"
		});
	}
	if (sources.length > 1) {
		if ([...new Set(sources.map((s) => s.runtime))].length > 1) throw new PagesError({
			code: "RUNTIME_CONFLICT",
			stage: "runtime",
			message: `Conflicting runtime types detected: ${sources.map((s) => `${s.file}: ${s.runtime}${s.version ? `@${s.version}` : ""}`).join(", ")}.`,
			remediation: "Align runtime declarations across .nvmrc, .node-version, .tool-versions, volta.node, engines.node, and devEngines.runtime, or set the runtime input explicitly."
		});
	}
	const versionedSources = sources.filter((s) => s.version !== null);
	if (versionedSources.length > 1) {
		const majors = [];
		for (const s of versionedSources) {
			const version = s.version;
			const parsed = parseVersion(version);
			if (!parsed) {
				if (version === "lts/*" || version === "lts") continue;
				throw new PagesError({
					code: "INVALID_NODE_VERSION",
					stage: "runtime",
					message: `Invalid runtime version "${version}" in ${s.file}.`,
					remediation: "Specify a valid version (e.g. 26, 26.0.0, or lts/*)."
				});
			}
			majors.push(parsed.major);
		}
		if ([...new Set(majors)].length > 1) throw new PagesError({
			code: "RUNTIME_VERSION_CONFLICT",
			stage: "runtime",
			message: `Conflicting runtime versions detected: ${versionedSources.map((s) => `${s.file}: ${s.version}`).join(", ")}.`,
			remediation: "Align runtime version declarations across .nvmrc, .node-version, .tool-versions, volta.node, engines.node, and devEngines.runtime, or set the node-version input explicitly."
		});
	}
	if (sources.length > 0) {
		const primary = sources[0];
		const runtime = primary.runtime;
		const version = primary.version;
		const sourceMap = {
			"package.json (devEngines.runtime)": "devEngines",
			".nvmrc": "nvmrc",
			".node-version": "node-version",
			".tool-versions": "tool-versions",
			"package.json (volta.node)": "volta",
			"package.json (engines.node)": "engines"
		};
		if (runtime === "bun") {
			if (version) validateBunVersion$1(version, primary.file);
			return {
				runtime: "bun",
				version,
				source: sourceMap[primary.file] ?? "devEngines",
				configFile: primary.file
			};
		}
		if (version) validateNodeVersion(version, primary.file);
		else return {
			runtime: "node",
			version: DEFAULT_NODE_VERSION,
			source: sourceMap[primary.file] ?? "devEngines",
			configFile: primary.file
		};
		return {
			runtime: "node",
			version,
			source: sourceMap[primary.file] ?? "devEngines",
			configFile: primary.file
		};
	}
	return {
		runtime: "node",
		version: DEFAULT_NODE_VERSION,
		source: "default",
		configFile: null
	};
}
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/internal/constants.js
var require_constants = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	module.exports = {
		MAX_LENGTH: 256,
		MAX_SAFE_COMPONENT_LENGTH: 16,
		MAX_SAFE_BUILD_LENGTH: 250,
		MAX_SAFE_INTEGER: Number.MAX_SAFE_INTEGER || 
		/* istanbul ignore next */ 0x1fffffffffffff,
		WHITESPACE_CHARACTERS: [
			"	",
			"\n",
			"\v",
			"\f",
			"\r",
			" ",
			"\xA0",
			" ",
			" ",
			" ",
			" ",
			" ",
			" ",
			" ",
			" ",
			" ",
			" ",
			" ",
			" ",
			"\u2028",
			"\u2029",
			" ",
			" ",
			"　",
			"﻿"
		],
		RELEASE_TYPES: [
			"major",
			"premajor",
			"minor",
			"preminor",
			"patch",
			"prepatch",
			"prerelease"
		],
		SEMVER_SPEC_VERSION: "2.0.0",
		FLAG_INCLUDE_PRERELEASE: 1,
		FLAG_LOOSE: 2
	};
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/internal/debug.js
var require_debug = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	module.exports = typeof process === "object" && process.env && process.env.NODE_DEBUG && /\bsemver\b/i.test(process.env.NODE_DEBUG) ? (...args) => console.error("SEMVER", ...args) : () => {};
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/internal/re.js
var require_re = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const { MAX_SAFE_COMPONENT_LENGTH, MAX_SAFE_BUILD_LENGTH, MAX_LENGTH } = require_constants();
	const debug = require_debug();
	exports = module.exports = {};
	const re = exports.re = [];
	const safeRe = exports.safeRe = [];
	const src = exports.src = [];
	const safeSrc = exports.safeSrc = [];
	const t = exports.t = {};
	let R = 0;
	const LETTERDASHNUMBER = "[a-zA-Z0-9-]";
	const safeRegexReplacements = [
		["\\s", 1],
		["\\d", MAX_LENGTH],
		[LETTERDASHNUMBER, MAX_SAFE_BUILD_LENGTH]
	];
	const makeSafeRegex = (value) => {
		for (const [token, max] of safeRegexReplacements) value = value.split(`${token}*`).join(`${token}{0,${max}}`).split(`${token}+`).join(`${token}{1,${max}}`);
		return value;
	};
	const createToken = (name, value, isGlobal) => {
		const safe = makeSafeRegex(value);
		const index = R++;
		debug(name, index, value);
		t[name] = index;
		src[index] = value;
		safeSrc[index] = safe;
		re[index] = new RegExp(value, isGlobal ? "g" : void 0);
		safeRe[index] = new RegExp(safe, isGlobal ? "g" : void 0);
	};
	createToken("NUMERICIDENTIFIER", "0|[1-9]\\d*");
	createToken("NUMERICIDENTIFIERLOOSE", "\\d+");
	createToken("NONNUMERICIDENTIFIER", `\\d*[a-zA-Z-]${LETTERDASHNUMBER}*`);
	createToken("MAINVERSION", `(${src[t.NUMERICIDENTIFIER]})\\.(${src[t.NUMERICIDENTIFIER]})\\.(${src[t.NUMERICIDENTIFIER]})`);
	createToken("MAINVERSIONLOOSE", `(${src[t.NUMERICIDENTIFIERLOOSE]})\\.(${src[t.NUMERICIDENTIFIERLOOSE]})\\.(${src[t.NUMERICIDENTIFIERLOOSE]})`);
	createToken("PRERELEASEIDENTIFIER", `(?:${src[t.NONNUMERICIDENTIFIER]}|${src[t.NUMERICIDENTIFIER]})`);
	createToken("PRERELEASEIDENTIFIERLOOSE", `(?:${src[t.NONNUMERICIDENTIFIER]}|${src[t.NUMERICIDENTIFIERLOOSE]})`);
	createToken("PRERELEASE", `(?:-(${src[t.PRERELEASEIDENTIFIER]}(?:\\.${src[t.PRERELEASEIDENTIFIER]})*))`);
	createToken("PRERELEASELOOSE", `(?:-?(${src[t.PRERELEASEIDENTIFIERLOOSE]}(?:\\.${src[t.PRERELEASEIDENTIFIERLOOSE]})*))`);
	createToken("BUILDIDENTIFIER", `${LETTERDASHNUMBER}+`);
	createToken("BUILD", `(?:\\+(${src[t.BUILDIDENTIFIER]}(?:\\.${src[t.BUILDIDENTIFIER]})*))`);
	createToken("FULLPLAIN", `v?${src[t.MAINVERSION]}${src[t.PRERELEASE]}?${src[t.BUILD]}?`);
	createToken("FULL", `^${src[t.FULLPLAIN]}$`);
	createToken("LOOSEPLAIN", `[v=\\s]*${src[t.MAINVERSIONLOOSE]}${src[t.PRERELEASELOOSE]}?${src[t.BUILD]}?`);
	createToken("LOOSE", `^${src[t.LOOSEPLAIN]}$`);
	createToken("GTLT", "((?:<|>)?=?)");
	createToken("XRANGEIDENTIFIERLOOSE", `${src[t.NUMERICIDENTIFIERLOOSE]}|x|X|\\*`);
	createToken("XRANGEIDENTIFIER", `${src[t.NUMERICIDENTIFIER]}|x|X|\\*`);
	createToken("XRANGEPLAIN", `[v=\\s]*(${src[t.XRANGEIDENTIFIER]})(?:\\.(${src[t.XRANGEIDENTIFIER]})(?:\\.(${src[t.XRANGEIDENTIFIER]})(?:${src[t.PRERELEASE]})?${src[t.BUILD]}?)?)?`);
	createToken("XRANGEPLAINLOOSE", `[v=\\s]*(${src[t.XRANGEIDENTIFIERLOOSE]})(?:\\.(${src[t.XRANGEIDENTIFIERLOOSE]})(?:\\.(${src[t.XRANGEIDENTIFIERLOOSE]})(?:${src[t.PRERELEASELOOSE]})?${src[t.BUILD]}?)?)?`);
	createToken("XRANGE", `^${src[t.GTLT]}\\s*${src[t.XRANGEPLAIN]}$`);
	createToken("XRANGELOOSE", `^${src[t.GTLT]}\\s*${src[t.XRANGEPLAINLOOSE]}$`);
	createToken("COERCEPLAIN", `(^|[^\\d])(\\d{1,${MAX_SAFE_COMPONENT_LENGTH}})(?:\\.(\\d{1,${MAX_SAFE_COMPONENT_LENGTH}}))?(?:\\.(\\d{1,${MAX_SAFE_COMPONENT_LENGTH}}))?`);
	createToken("COERCE", `${src[t.COERCEPLAIN]}(?:$|[^\\d])`);
	createToken("COERCEFULL", src[t.COERCEPLAIN] + `(?:${src[t.PRERELEASE]})?(?:${src[t.BUILD]})?(?:$|[^\\d])`);
	createToken("COERCERTL", src[t.COERCE], true);
	createToken("COERCERTLFULL", src[t.COERCEFULL], true);
	createToken("LONETILDE", "(?:~>?)");
	createToken("TILDETRIM", `(\\s*)${src[t.LONETILDE]}\\s+`, true);
	exports.tildeTrimReplace = "$1~";
	createToken("TILDE", `^${src[t.LONETILDE]}${src[t.XRANGEPLAIN]}$`);
	createToken("TILDELOOSE", `^${src[t.LONETILDE]}${src[t.XRANGEPLAINLOOSE]}$`);
	createToken("LONECARET", "(?:\\^)");
	createToken("CARETTRIM", `(\\s*)${src[t.LONECARET]}\\s+`, true);
	exports.caretTrimReplace = "$1^";
	createToken("CARET", `^${src[t.LONECARET]}${src[t.XRANGEPLAIN]}$`);
	createToken("CARETLOOSE", `^${src[t.LONECARET]}${src[t.XRANGEPLAINLOOSE]}$`);
	createToken("COMPARATORLOOSE", `^${src[t.GTLT]}\\s*(${src[t.LOOSEPLAIN]})$|^$`);
	createToken("COMPARATOR", `^${src[t.GTLT]}\\s*(${src[t.FULLPLAIN]})$|^$`);
	createToken("COMPARATORTRIM", `(\\s*)${src[t.GTLT]}\\s*(${src[t.LOOSEPLAIN]}|${src[t.XRANGEPLAIN]})`, true);
	exports.comparatorTrimReplace = "$1$2$3";
	createToken("HYPHENRANGE", `^\\s*(${src[t.XRANGEPLAIN]})\\s+-\\s+(${src[t.XRANGEPLAIN]})\\s*$`);
	createToken("HYPHENRANGELOOSE", `^\\s*(${src[t.XRANGEPLAINLOOSE]})\\s+-\\s+(${src[t.XRANGEPLAINLOOSE]})\\s*$`);
	createToken("STAR", "(<|>)?=?\\s*\\*");
	createToken("GTE0", "^\\s*>=\\s*0\\.0\\.0\\s*$");
	createToken("GTE0PRE", "^\\s*>=\\s*0\\.0\\.0-0\\s*$");
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/internal/parse-options.js
var require_parse_options = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const looseOption = Object.freeze({ loose: true });
	const emptyOpts = Object.freeze({});
	const parseOptions = (options) => {
		if (!options) return emptyOpts;
		if (typeof options !== "object") return looseOption;
		return options;
	};
	module.exports = parseOptions;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/internal/identifiers.js
var require_identifiers = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const numeric = /^[0-9]+$/;
	const compareIdentifiers = (a, b) => {
		if (typeof a === "number" && typeof b === "number") return a === b ? 0 : a < b ? -1 : 1;
		const anum = numeric.test(a);
		const bnum = numeric.test(b);
		if (anum && bnum) {
			a = +a;
			b = +b;
		}
		return a === b ? 0 : anum && !bnum ? -1 : bnum && !anum ? 1 : a < b ? -1 : 1;
	};
	const rcompareIdentifiers = (a, b) => compareIdentifiers(b, a);
	module.exports = {
		compareIdentifiers,
		rcompareIdentifiers
	};
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/classes/semver.js
var require_semver$1 = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const debug = require_debug();
	const { MAX_LENGTH, MAX_SAFE_INTEGER } = require_constants();
	const { safeRe: re, t } = require_re();
	const parseOptions = require_parse_options();
	const { compareIdentifiers } = require_identifiers();
	const isPrereleaseIdentifier = (prerelease, identifier) => {
		const identifiers = identifier.split(".");
		if (identifiers.length > prerelease.length) return false;
		for (let i = 0; i < identifiers.length; i++) if (compareIdentifiers(prerelease[i], identifiers[i]) !== 0) return false;
		return true;
	};
	module.exports = class SemVer {
		constructor(version, options) {
			options = parseOptions(options);
			if (version instanceof SemVer) {
				if (version.loose === !!options.loose && version.includePrerelease === !!options.includePrerelease) return version;
				else version = version.version;
			} else if (typeof version !== "string") throw new TypeError(`Invalid version. Must be a string. Got type "${typeof version}".`);
			if (version.length > MAX_LENGTH) throw new TypeError(`version is longer than ${MAX_LENGTH} characters`);
			debug("SemVer", version, options);
			this.options = options;
			this.loose = !!options.loose;
			this.includePrerelease = !!options.includePrerelease;
			const m = version.trim().match(options.loose ? re[t.LOOSE] : re[t.FULL]);
			if (!m) throw new TypeError(`Invalid Version: ${version}`);
			this.raw = version;
			this.major = +m[1];
			this.minor = +m[2];
			this.patch = +m[3];
			if (this.major > MAX_SAFE_INTEGER || this.major < 0) throw new TypeError("Invalid major version");
			if (this.minor > MAX_SAFE_INTEGER || this.minor < 0) throw new TypeError("Invalid minor version");
			if (this.patch > MAX_SAFE_INTEGER || this.patch < 0) throw new TypeError("Invalid patch version");
			if (!m[4]) this.prerelease = [];
			else this.prerelease = m[4].split(".").map((id) => {
				if (/^[0-9]+$/.test(id)) {
					const num = +id;
					if (num >= 0 && num < MAX_SAFE_INTEGER) return num;
				}
				return id;
			});
			this.build = m[5] ? m[5].split(".") : [];
			this.format();
		}
		format() {
			this.version = `${this.major}.${this.minor}.${this.patch}`;
			if (this.prerelease.length) this.version += `-${this.prerelease.join(".")}`;
			return this.version;
		}
		toString() {
			return this.version;
		}
		compare(other) {
			debug("SemVer.compare", this.version, this.options, other);
			if (!(other instanceof SemVer)) {
				if (typeof other === "string" && other === this.version) return 0;
				other = new SemVer(other, this.options);
			}
			if (other.version === this.version) return 0;
			return this.compareMain(other) || this.comparePre(other);
		}
		compareMain(other) {
			if (!(other instanceof SemVer)) other = new SemVer(other, this.options);
			if (this.major < other.major) return -1;
			if (this.major > other.major) return 1;
			if (this.minor < other.minor) return -1;
			if (this.minor > other.minor) return 1;
			if (this.patch < other.patch) return -1;
			if (this.patch > other.patch) return 1;
			return 0;
		}
		comparePre(other) {
			if (!(other instanceof SemVer)) other = new SemVer(other, this.options);
			if (this.prerelease.length && !other.prerelease.length) return -1;
			else if (!this.prerelease.length && other.prerelease.length) return 1;
			else if (!this.prerelease.length && !other.prerelease.length) return 0;
			let i = 0;
			do {
				const a = this.prerelease[i];
				const b = other.prerelease[i];
				debug("prerelease compare", i, a, b);
				if (a === void 0 && b === void 0) return 0;
				else if (b === void 0) return 1;
				else if (a === void 0) return -1;
				else if (a === b) continue;
				else return compareIdentifiers(a, b);
			} while (++i);
		}
		compareBuild(other) {
			if (!(other instanceof SemVer)) other = new SemVer(other, this.options);
			let i = 0;
			do {
				const a = this.build[i];
				const b = other.build[i];
				debug("build compare", i, a, b);
				if (a === void 0 && b === void 0) return 0;
				else if (b === void 0) return 1;
				else if (a === void 0) return -1;
				else if (a === b) continue;
				else return compareIdentifiers(a, b);
			} while (++i);
		}
		inc(release, identifier, identifierBase) {
			if (release.startsWith("pre")) {
				if (!identifier && identifierBase === false) throw new Error("invalid increment argument: identifier is empty");
				if (identifier) {
					const match = `-${identifier}`.match(this.options.loose ? re[t.PRERELEASELOOSE] : re[t.PRERELEASE]);
					if (!match || match[1] !== identifier) throw new Error(`invalid identifier: ${identifier}`);
				}
			}
			switch (release) {
				case "premajor":
					this.prerelease.length = 0;
					this.patch = 0;
					this.minor = 0;
					this.major++;
					this.inc("pre", identifier, identifierBase);
					break;
				case "preminor":
					this.prerelease.length = 0;
					this.patch = 0;
					this.minor++;
					this.inc("pre", identifier, identifierBase);
					break;
				case "prepatch":
					this.prerelease.length = 0;
					this.inc("patch", identifier, identifierBase);
					this.inc("pre", identifier, identifierBase);
					break;
				case "prerelease":
					if (this.prerelease.length === 0) this.inc("patch", identifier, identifierBase);
					this.inc("pre", identifier, identifierBase);
					break;
				case "release":
					if (this.prerelease.length === 0) throw new Error(`version ${this.raw} is not a prerelease`);
					this.prerelease.length = 0;
					break;
				case "major":
					if (this.minor !== 0 || this.patch !== 0 || this.prerelease.length === 0) this.major++;
					this.minor = 0;
					this.patch = 0;
					this.prerelease = [];
					break;
				case "minor":
					if (this.patch !== 0 || this.prerelease.length === 0) this.minor++;
					this.patch = 0;
					this.prerelease = [];
					break;
				case "patch":
					if (this.prerelease.length === 0) this.patch++;
					this.prerelease = [];
					break;
				case "pre": {
					const base = Number(identifierBase) ? 1 : 0;
					if (this.prerelease.length === 0) this.prerelease = [base];
					else {
						let i = this.prerelease.length;
						while (--i >= 0) if (typeof this.prerelease[i] === "number") {
							this.prerelease[i]++;
							i = -2;
						}
						if (i === -1) {
							if (identifier === this.prerelease.join(".") && identifierBase === false) throw new Error("invalid increment argument: identifier already exists");
							this.prerelease.push(base);
						}
					}
					if (identifier) {
						let prerelease = [identifier, base];
						if (identifierBase === false) prerelease = [identifier];
						if (isPrereleaseIdentifier(this.prerelease, identifier)) {
							const prereleaseBase = this.prerelease[identifier.split(".").length];
							if (isNaN(prereleaseBase)) this.prerelease = prerelease;
						} else this.prerelease = prerelease;
					}
					break;
				}
				default: throw new Error(`invalid increment argument: ${release}`);
			}
			this.raw = this.format();
			if (this.build.length) this.raw += `+${this.build.join(".")}`;
			return this;
		}
	};
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/functions/parse.js
var require_parse = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const SemVer = require_semver$1();
	const parse = (version, options, throwErrors = false) => {
		if (version instanceof SemVer) return version;
		try {
			return new SemVer(version, options);
		} catch (er) {
			if (!throwErrors) return null;
			throw er;
		}
	};
	module.exports = parse;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/functions/valid.js
var require_valid$1 = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const parse = require_parse();
	const valid = (version, options) => {
		const v = parse(version, options);
		return v ? v.version : null;
	};
	module.exports = valid;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/functions/clean.js
var require_clean = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const parse = require_parse();
	const clean = (version, options) => {
		const s = parse(version.trim().replace(/^[=v]+/, ""), options);
		return s ? s.version : null;
	};
	module.exports = clean;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/functions/inc.js
var require_inc = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const SemVer = require_semver$1();
	const inc = (version, release, options, identifier, identifierBase) => {
		if (typeof options === "string") {
			identifierBase = identifier;
			identifier = options;
			options = void 0;
		}
		try {
			return new SemVer(version instanceof SemVer ? version.version : version, options).inc(release, identifier, identifierBase).version;
		} catch (er) {
			return null;
		}
	};
	module.exports = inc;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/functions/diff.js
var require_diff = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const parse = require_parse();
	const diff = (version1, version2) => {
		const v1 = parse(version1, null, true);
		const v2 = parse(version2, null, true);
		const comparison = v1.compare(v2);
		if (comparison === 0) return null;
		const v1Higher = comparison > 0;
		const highVersion = v1Higher ? v1 : v2;
		const lowVersion = v1Higher ? v2 : v1;
		const highHasPre = !!highVersion.prerelease.length;
		if (!!lowVersion.prerelease.length && !highHasPre) {
			if (!lowVersion.patch && !lowVersion.minor) return "major";
			if (lowVersion.compareMain(highVersion) === 0) {
				if (lowVersion.minor && !lowVersion.patch) return "minor";
				return "patch";
			}
		}
		const prefix = highHasPre ? "pre" : "";
		if (v1.major !== v2.major) return prefix + "major";
		if (v1.minor !== v2.minor) return prefix + "minor";
		if (v1.patch !== v2.patch) return prefix + "patch";
		return "prerelease";
	};
	module.exports = diff;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/functions/major.js
var require_major = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const SemVer = require_semver$1();
	const major = (a, loose) => new SemVer(a, loose).major;
	module.exports = major;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/functions/minor.js
var require_minor = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const SemVer = require_semver$1();
	const minor = (a, loose) => new SemVer(a, loose).minor;
	module.exports = minor;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/functions/patch.js
var require_patch = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const SemVer = require_semver$1();
	const patch = (a, loose) => new SemVer(a, loose).patch;
	module.exports = patch;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/functions/prerelease.js
var require_prerelease = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const parse = require_parse();
	const prerelease = (version, options) => {
		const parsed = parse(version, options);
		return parsed && parsed.prerelease.length ? parsed.prerelease : null;
	};
	module.exports = prerelease;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/functions/compare.js
var require_compare = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const SemVer = require_semver$1();
	const compare = (a, b, loose) => new SemVer(a, loose).compare(new SemVer(b, loose));
	module.exports = compare;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/functions/rcompare.js
var require_rcompare = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const compare = require_compare();
	const rcompare = (a, b, loose) => compare(b, a, loose);
	module.exports = rcompare;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/functions/compare-loose.js
var require_compare_loose = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const compare = require_compare();
	const compareLoose = (a, b) => compare(a, b, true);
	module.exports = compareLoose;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/functions/compare-build.js
var require_compare_build = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const SemVer = require_semver$1();
	const compareBuild = (a, b, loose) => {
		const versionA = new SemVer(a, loose);
		const versionB = new SemVer(b, loose);
		return versionA.compare(versionB) || versionA.compareBuild(versionB);
	};
	module.exports = compareBuild;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/functions/sort.js
var require_sort = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const compareBuild = require_compare_build();
	const sort = (list, loose) => list.sort((a, b) => compareBuild(a, b, loose));
	module.exports = sort;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/functions/rsort.js
var require_rsort = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const compareBuild = require_compare_build();
	const rsort = (list, loose) => list.sort((a, b) => compareBuild(b, a, loose));
	module.exports = rsort;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/functions/gt.js
var require_gt = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const compare = require_compare();
	const gt = (a, b, loose) => compare(a, b, loose) > 0;
	module.exports = gt;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/functions/lt.js
var require_lt = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const compare = require_compare();
	const lt = (a, b, loose) => compare(a, b, loose) < 0;
	module.exports = lt;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/functions/eq.js
var require_eq = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const compare = require_compare();
	const eq = (a, b, loose) => compare(a, b, loose) === 0;
	module.exports = eq;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/functions/neq.js
var require_neq = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const compare = require_compare();
	const neq = (a, b, loose) => compare(a, b, loose) !== 0;
	module.exports = neq;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/functions/gte.js
var require_gte = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const compare = require_compare();
	const gte = (a, b, loose) => compare(a, b, loose) >= 0;
	module.exports = gte;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/functions/lte.js
var require_lte = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const compare = require_compare();
	const lte = (a, b, loose) => compare(a, b, loose) <= 0;
	module.exports = lte;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/functions/cmp.js
var require_cmp = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const eq = require_eq();
	const neq = require_neq();
	const gt = require_gt();
	const gte = require_gte();
	const lt = require_lt();
	const lte = require_lte();
	const cmp = (a, op, b, loose) => {
		switch (op) {
			case "===":
				if (typeof a === "object") a = a.version;
				if (typeof b === "object") b = b.version;
				return a === b;
			case "!==":
				if (typeof a === "object") a = a.version;
				if (typeof b === "object") b = b.version;
				return a !== b;
			case "":
			case "=":
			case "==": return eq(a, b, loose);
			case "!=": return neq(a, b, loose);
			case ">": return gt(a, b, loose);
			case ">=": return gte(a, b, loose);
			case "<": return lt(a, b, loose);
			case "<=": return lte(a, b, loose);
			default: throw new TypeError(`Invalid operator: ${op}`);
		}
	};
	module.exports = cmp;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/functions/coerce.js
var require_coerce = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const SemVer = require_semver$1();
	const parse = require_parse();
	const { safeRe: re, t } = require_re();
	const coerce = (version, options) => {
		if (version instanceof SemVer) return version;
		if (typeof version === "number") version = String(version);
		if (typeof version !== "string") return null;
		options = options || {};
		let match = null;
		if (!options.rtl) match = version.match(options.includePrerelease ? re[t.COERCEFULL] : re[t.COERCE]);
		else {
			const coerceRtlRegex = options.includePrerelease ? re[t.COERCERTLFULL] : re[t.COERCERTL];
			let next;
			while ((next = coerceRtlRegex.exec(version)) && (!match || match.index + match[0].length !== version.length)) {
				if (!match || next.index + next[0].length !== match.index + match[0].length) match = next;
				coerceRtlRegex.lastIndex = next.index + next[1].length + next[2].length;
			}
			coerceRtlRegex.lastIndex = -1;
		}
		if (match === null) return null;
		const major = match[2];
		const minor = match[3] || "0";
		const patch = match[4] || "0";
		const prerelease = options.includePrerelease && match[5] ? `-${match[5]}` : "";
		const build = options.includePrerelease && match[6] ? `+${match[6]}` : "";
		return parse(`${major}.${minor}.${patch}${prerelease}${build}`, options);
	};
	module.exports = coerce;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/functions/truncate.js
var require_truncate = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const parse = require_parse();
	const constants = require_constants();
	const SemVer = require_semver$1();
	const truncate = (version, truncation, options) => {
		if (!constants.RELEASE_TYPES.includes(truncation)) return null;
		const clonedVersion = cloneInputVersion(version, options);
		return clonedVersion && doTruncation(clonedVersion, truncation);
	};
	const cloneInputVersion = (version, options) => {
		const versionStringToParse = version instanceof SemVer ? version.version : version;
		return parse(versionStringToParse, options);
	};
	const doTruncation = (version, truncation) => {
		if (isPrerelease(truncation)) return version.version;
		version.prerelease = [];
		switch (truncation) {
			case "major":
				version.minor = 0;
				version.patch = 0;
				break;
			case "minor": version.patch = 0;
		}
		return version.format();
	};
	const isPrerelease = (type) => {
		return type.startsWith("pre");
	};
	module.exports = truncate;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/internal/lrucache.js
var require_lrucache = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	var LRUCache = class {
		constructor() {
			this.max = 1e3;
			this.map = /* @__PURE__ */ new Map();
		}
		get(key) {
			const value = this.map.get(key);
			if (value === void 0) return;
			else {
				this.map.delete(key);
				this.map.set(key, value);
				return value;
			}
		}
		delete(key) {
			return this.map.delete(key);
		}
		set(key, value) {
			if (!this.delete(key) && value !== void 0) {
				if (this.map.size >= this.max) {
					const firstKey = this.map.keys().next().value;
					this.delete(firstKey);
				}
				this.map.set(key, value);
			}
			return this;
		}
	};
	module.exports = LRUCache;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/internal/trim-comparator-whitespace.js
var require_trim_comparator_whitespace = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const { MAX_LENGTH, MAX_SAFE_BUILD_LENGTH, WHITESPACE_CHARACTERS } = require_constants();
	/**
	* Remembers the last two rows of digits so their characters need not be reread.
	* Positions start at -1 until a row has been found.
	*
	* @typedef {object} DigitRunCache
	* @property {number} start The first character of the most recently found row.
	* @property {number} end The position after that row's last character.
	* @property {number} previousStart The first character of the previous row.
	* @property {number} previousEnd The position after the previous row.
	*/
	const whitespace = /* @__PURE__ */ new Uint8Array(65536);
	for (const char of WHITESPACE_CHARACTERS) whitespace[char.charCodeAt(0)] = 1;
	/**
	* Checks whether a character is whitespace, like a space, tab, or newline.
	* Looking past the end of the string returns false.
	*
	* @param {string|undefined} char One character, or undefined past the string's end.
	* @returns {boolean} Whether the character is whitespace.
	* @example isWhitespace(' ') // true
	* @example isWhitespace('1') // false
	*/
	const isWhitespace = (char) => char !== void 0 && whitespace[char.charCodeAt(0)] === 1;
	/**
	* Checks for v, =, or whitespace before the version number.
	* These are historical version prefixes, not range operators:
	* < and > are handled separately, as are tilde and caret ranges.
	*
	* @param {string|undefined} char One character to check.
	* @returns {boolean} Whether the character can belong to a version prefix.
	* @example isVersionPrefix('=') // true
	* @example isVersionPrefix('>') // false
	*/
	const isVersionPrefix = (char) => char === "v" || char === "=" || isWhitespace(char);
	/**
	* Checks whether a character is one of the digits 0 through 9.
	*
	* @param {string|undefined} char One character to check.
	* @returns {boolean} Whether the character is an ASCII digit.
	* @example isDigit('7') // true
	* @example isDigit('.') // false
	*/
	const isDigit = (char) => char !== void 0 && char >= "0" && char <= "9";
	/**
	* Checks whether a character is an English letter, uppercase or lowercase.
	*
	* @param {string|undefined} char One character to check.
	* @returns {boolean} Whether the character is an ASCII letter.
	* @example isLetter('b') // true
	* @example isLetter('7') // false
	*/
	const isLetter = (char) => char !== void 0 && (char >= "a" && char <= "z" || char >= "A" && char <= "Z");
	/**
	* Checks for a letter, digit, or hyphen: the characters allowed inside
	* prerelease and build names such as beta-1.
	*
	* @param {string|undefined} char One character to check.
	* @returns {boolean} Whether the character can be part of an identifier.
	* @example isIdentifierCharacter('-') // true
	* @example isIdentifierCharacter('.') // false; dots separate identifiers
	*/
	const isIdentifierCharacter = (char) => isDigit(char) || isLetter(char) || char === "-";
	/**
	* Checks whether a version component can begin here: with a digit or
	* a wildcard such as x, X, or *.
	*
	* @param {string|undefined} char One character to check.
	* @returns {boolean} Whether a number or wildcard can start with this character.
	* @example isVersionStart('x') // true
	* @example isVersionStart('v') // false; v belongs to the prefix
	*/
	const isVersionStart = (char) => isDigit(char) || char === "x" || char === "X" || char === "*";
	/**
	* Finds the end of a row of digits, but returns no more than limit digits.
	* Remembers the last two rows so looking at them again does not reread them.
	*
	* @param {string} range The text to read; it is not changed.
	* @param {number} start The position of the first character to check.
	* @param {number} limit The most digit characters the returned match can include.
	* @param {DigitRunCache} digitRuns Shared cache of digit-run positions, updated in place.
	* @returns {number} The position after the matched digits, or start if none match.
	* @example findDigitsEndIndex('123abc', 0, 10, digitRuns) // 3, pointing at a
	* @example findDigitsEndIndex('123abc', 0, 2, digitRuns) // 2, pointing at the unread 3
	*/
	const findDigitsEndIndex = (range, start, limit, digitRuns) => {
		if (!isDigit(range[start])) return start;
		if (start >= digitRuns.start && start < digitRuns.end) return Math.min(start + limit, digitRuns.end);
		if (start >= digitRuns.previousStart && start < digitRuns.previousEnd) return Math.min(start + limit, digitRuns.previousEnd);
		let end = start + 1;
		while (isDigit(range[end])) end++;
		digitRuns.previousStart = digitRuns.start;
		digitRuns.previousEnd = digitRuns.end;
		digitRuns.start = start;
		digitRuns.end = end;
		return Math.min(start + limit, end);
	};
	/**
	* Reads a number using the old regex's length and leading-zero rules.
	* Strict mode reads just the first zero in 012; loose mode can read all three.
	*
	* @param {string} range The text to read; it is not changed.
	* @param {number} start The position where the number should begin.
	* @param {boolean} loose Whether to allow leading zeros.
	* @param {DigitRunCache} digitRuns Shared digit-run cache, updated as needed.
	* @returns {number} The position after the matched digits, not their numeric value.
	* @example findVersionNumberEndIndex('012', 0, false, digitRuns) // 1
	* @example findVersionNumberEndIndex('012', 0, true, digitRuns) // 3
	*/
	const findVersionNumberEndIndex = (range, start, loose, digitRuns) => {
		if (!loose && range[start] === "0") return start + 1;
		return findDigitsEndIndex(range, start, loose ? MAX_LENGTH : MAX_LENGTH + 1, digitRuns);
	};
	/**
	* Reads one piece of a prerelease name, such as beta or 1 in beta.1.
	* Tries the letter-or-hyphen form first, then the number-only form.
	*
	* @param {string} range The text to read; it is not changed.
	* @param {number} start The position where the identifier should begin.
	* @param {boolean} loose Whether numeric identifiers may have leading zeros.
	* @param {DigitRunCache} digitRuns Shared digit-run cache, updated as needed.
	* @returns {number} The position after the identifier, or start if none matches.
	* @example findPrereleaseIdentifierEndIndex('beta.1', 0, false, digitRuns) // 4, at the dot
	* @example findPrereleaseIdentifierEndIndex('001beta', 0, false, digitRuns) // 7
	*/
	const findPrereleaseIdentifierEndIndex = (range, start, loose, digitRuns) => {
		const digitsEnd = findDigitsEndIndex(range, start, MAX_LENGTH, digitRuns);
		if (isLetter(range[digitsEnd]) || range[digitsEnd] === "-") {
			let end = digitsEnd + 1;
			const limit = end + MAX_SAFE_BUILD_LENGTH;
			while (end < limit && isIdentifierCharacter(range[end])) end++;
			return end;
		}
		return findVersionNumberEndIndex(range, start, loose, digitRuns);
	};
	/**
	* Reads a prerelease suffix such as -beta.1, one dot-separated piece at a time.
	* Loose mode also allows the name without its opening hyphen.
	*
	* @param {string} range The text to read; it is not changed.
	* @param {number} start The position where the suffix should begin, including -.
	* @param {boolean} loose Whether the opening hyphen is optional and zeros allowed.
	* @param {DigitRunCache} digitRuns Shared digit-run cache, updated as needed.
	* @returns {number} The position after the matched suffix, or start if absent.
	* @example findPrereleaseEndIndex('-beta.1+sha', 0, false, digitRuns) // 7, at the plus
	* @example findPrereleaseEndIndex('beta', 0, false, digitRuns) // 0; no opening hyphen
	*/
	const findPrereleaseEndIndex = (range, start, loose, digitRuns) => {
		const hyphen = range[start] === "-";
		if (!loose && !hyphen) return start;
		const identifierStart = start + (hyphen ? 1 : 0);
		let end = findPrereleaseIdentifierEndIndex(range, identifierStart, loose, digitRuns);
		if (end === identifierStart) {
			if (!loose || !hyphen) return start;
			end = findPrereleaseIdentifierEndIndex(range, start, loose, digitRuns);
		}
		while (range[end] === ".") {
			const next = findPrereleaseIdentifierEndIndex(range, end + 1, loose, digitRuns);
			if (next === end + 1) break;
			end = next;
		}
		return end;
	};
	/**
	* Reads one build-name piece, such as sha or 123 in +sha.123.
	* Stops at a disallowed character or the old regex's length limit.
	*
	* @param {string} range The text to read; it is not changed.
	* @param {number} start The position where the identifier should begin.
	* @returns {number} The position after the identifier, or start if none matches.
	* @example findBuildIdentifierEndIndex('sha.123', 0) // 3, at the dot
	* @example findBuildIdentifierEndIndex('001', 0) // 3; leading zeros are allowed
	*/
	const findBuildIdentifierEndIndex = (range, start) => {
		let end = start;
		while (end - start < MAX_SAFE_BUILD_LENGTH && isIdentifierCharacter(range[end])) end++;
		return end;
	};
	/**
	* Reads optional build metadata such as +sha.123.
	* Leaves the position unchanged if there is no plus sign followed by a name.
	*
	* @param {string} range The text to read; it is not changed.
	* @param {number} start The position where the opening + should be.
	* @returns {number} The position after the matched metadata, or start if absent.
	* @example findBuildEndIndex('+sha.123 <2', 0) // 8, at the space
	* @example findBuildEndIndex('+', 0) // 0; a plus sign alone is not a match
	*/
	const findBuildEndIndex = (range, start) => {
		if (range[start] !== "+") return start;
		let end = findBuildIdentifierEndIndex(range, start + 1);
		if (end === start + 1) return start;
		while (range[end] === ".") {
			const next = findBuildIdentifierEndIndex(range, end + 1);
			if (next === end + 1) break;
			end = next;
		}
		return end;
	};
	/**
	* Reads three numbers separated by dots, then any prerelease and build suffixes.
	* Uses loose rules, so forms such as 01.02.03beta can match here.
	*
	* @param {string} range The text to read; it is not changed.
	* @param {number} start The position of the first number, after any prefix.
	* @param {DigitRunCache} digitRuns Shared digit-run cache, updated as needed.
	* @returns {number} The position after the version match, or start if none matches.
	* @example findLooseFullVersionEndIndex('1.2.3-beta+sha <2', 0, digitRuns) // 14
	* @example findLooseFullVersionEndIndex('1.2', 0, digitRuns) // 0; needs three numbers
	*/
	const findLooseFullVersionEndIndex = (range, start, digitRuns) => {
		let end = start;
		for (let component = 0; component < 3; component++) {
			const next = findVersionNumberEndIndex(range, end, true, digitRuns);
			if (next === end) return start;
			end = next;
			if (component < 2) {
				if (range[end] !== ".") return start;
				end++;
			}
		}
		const prereleaseEnd = findPrereleaseEndIndex(range, end, true, digitRuns);
		return findBuildEndIndex(range, prereleaseEnd);
	};
	/**
	* Reads one component of a partial or wildcard version, such as 2 or x in 2.x.
	* Numbers use strict leading-zero rules; wildcards take up one character.
	*
	* @param {string} range The text to read; it is not changed.
	* @param {number} start The position where the component should begin.
	* @param {DigitRunCache} digitRuns Shared digit-run cache, updated as needed.
	* @returns {number} The position after the component, or start if none matches.
	* @example findPartialVersionComponentEndIndex('2.x', 0, digitRuns) // 1, at the dot
	* @example findPartialVersionComponentEndIndex('2.x', 2, digitRuns) // 3, after x
	*/
	const findPartialVersionComponentEndIndex = (range, start, digitRuns) => {
		if (isDigit(range[start])) return findVersionNumberEndIndex(range, start, false, digitRuns);
		return isVersionStart(range[start]) ? start + 1 : start;
	};
	/**
	* Reads up to three components, allowing forms such as 1, 1.2, or 1.x.
	* After the third component, also reads any strict prerelease and build suffixes.
	*
	* @param {string} range The text to read; it is not changed.
	* @param {number} start The position of a number or wildcard, after any prefix.
	* @param {DigitRunCache} digitRuns Shared digit-run cache, updated as needed.
	* @returns {number} The position after the matched version text.
	* @example findPartialVersionEndIndex('1.x <2', 0, digitRuns) // 3, at the space
	* @example findPartialVersionEndIndex('1.', 0, digitRuns) // 1; the trailing dot is unread
	*/
	const findPartialVersionEndIndex = (range, start, digitRuns) => {
		let end = findPartialVersionComponentEndIndex(range, start, digitRuns);
		for (let component = 0; component < 2; component++) {
			if (range[end] !== ".") return end;
			const next = findPartialVersionComponentEndIndex(range, end + 1, digitRuns);
			if (next === end + 1) return end;
			end = next;
		}
		const prereleaseEnd = findPrereleaseEndIndex(range, end, false, digitRuns);
		return findBuildEndIndex(range, prereleaseEnd);
	};
	/**
	* Finds where a version match ends, without deciding whether the range is valid.
	* Tries a loose full version first, then a partial or wildcard version, just
	* like the old regex's LOOSEPLAIN and XRANGEPLAIN alternatives.
	*
	* @param {string} range The text to read; it is not changed.
	* @param {number} start The position of a number or wildcard, after any prefix.
	* @param {DigitRunCache} digitRuns Shared digit-run cache, updated as needed.
	* @returns {number} The position where scanning the next candidate can resume.
	* @example findVersionEndIndex('1.2.3 <2', 0, digitRuns) // 5, at the space
	* @example findVersionEndIndex('1.x <2', 0, digitRuns) // 3, at the space
	*/
	const findVersionEndIndex = (range, start, digitRuns) => {
		const fullVersionEnd = findLooseFullVersionEndIndex(range, start, digitRuns);
		return fullVersionEnd !== start ? fullVersionEnd : findPartialVersionEndIndex(range, start, digitRuns);
	};
	/**
	* Finds the one whitespace character the old replacement would remove.
	* Keeps leading whitespace, skips an optional operator, and checks immediately
	* after it. Returns -1 if there is nothing to remove.
	*
	* @param {string} range The text containing a candidate already found by the caller.
	* @param {number} matchStart The candidate's position, including leading whitespace.
	* @returns {number} The position of the removable whitespace, or -1 if absent.
	* @example findRemovableWhitespaceIndex(' > 1', 0) // 2; keep the space at position 0
	* @example findRemovableWhitespaceIndex('>1', 0) // -1
	*/
	const findRemovableWhitespaceIndex = (range, matchStart) => {
		let position = matchStart;
		if (isWhitespace(range[position])) position++;
		if (range[position] === "<" || range[position] === ">") position++;
		if (range[position] === "=") position++;
		return isWhitespace(range[position]) ? position : -1;
	};
	/**
	* Joins an operator to its version, turning > 1.2.3 into >1.2.3.
	* Copies everything else according to the old regex's matching rules.
	* Moves forward through prefixes and whole versions to avoid repeatedly
	* searching the same characters on long inputs.
	*
	* @param {string} range The range text to process; the original string is unchanged.
	* @returns {string} The range with matched operator whitespace removed.
	* @example trimComparatorWhitespace('> 1.2.3 < 2') // '>1.2.3 <2'
	* @example trimComparatorWhitespace('> invalid') // '> invalid'
	*/
	const trimComparatorWhitespace = (range) => {
		let result = "";
		let copyFrom = 0;
		let cursor = 0;
		const digitRuns = {
			start: -1,
			end: -1,
			previousStart: -1,
			previousEnd: -1
		};
		while (cursor < range.length) {
			const matchStart = cursor;
			if (range[cursor] === "<" || range[cursor] === ">") cursor++;
			else if (!isVersionPrefix(range[cursor]) && !isVersionStart(range[cursor])) {
				cursor++;
				continue;
			}
			while (cursor < range.length && isVersionPrefix(range[cursor])) cursor++;
			if (!isVersionStart(range[cursor])) continue;
			const whitespacePosition = findRemovableWhitespaceIndex(range, matchStart);
			if (whitespacePosition !== -1) {
				result += range.slice(copyFrom, whitespacePosition);
				copyFrom = whitespacePosition + 1;
			}
			cursor = findVersionEndIndex(range, cursor, digitRuns);
		}
		return result + range.slice(copyFrom);
	};
	module.exports = trimComparatorWhitespace;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/classes/range.js
var require_range = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const SPACE_CHARACTERS = /\s+/g;
	module.exports = class Range {
		constructor(range, options) {
			options = parseOptions(options);
			if (range instanceof Range) {
				if (range.loose === !!options.loose && range.includePrerelease === !!options.includePrerelease) return range;
				else return new Range(range.raw, options);
			}
			if (range instanceof Comparator) {
				this.raw = range.value;
				this.set = [[range]];
				this.formatted = void 0;
				return this;
			}
			this.options = options;
			this.loose = !!options.loose;
			this.includePrerelease = !!options.includePrerelease;
			this.raw = range.trim().replace(SPACE_CHARACTERS, " ");
			this.set = this.raw.split("||").map((r) => this.parseRange(r.trim())).filter((c) => c.length);
			if (!this.set.length) throw new TypeError(`Invalid SemVer Range: ${this.raw}`);
			if (this.set.length > 1) {
				const first = this.set[0];
				this.set = this.set.filter((c) => !isNullSet(c[0]));
				if (this.set.length === 0) this.set = [first];
				else if (this.set.length > 1) {
					for (const c of this.set) if (c.length === 1 && isAny(c[0])) {
						this.set = [c];
						break;
					}
				}
			}
			this.formatted = void 0;
		}
		get range() {
			if (this.formatted === void 0) {
				this.formatted = "";
				for (let i = 0; i < this.set.length; i++) {
					if (i > 0) this.formatted += "||";
					const comps = this.set[i];
					for (let k = 0; k < comps.length; k++) {
						if (k > 0) this.formatted += " ";
						this.formatted += comps[k].toString().trim();
					}
				}
			}
			return this.formatted;
		}
		format() {
			return this.range;
		}
		toString() {
			return this.range;
		}
		parseRange(range) {
			range = range.replace(BUILDSTRIPRE, "");
			const memoKey = ((this.options.includePrerelease && FLAG_INCLUDE_PRERELEASE) | (this.options.loose && FLAG_LOOSE)) + ":" + range;
			const cached = cache.get(memoKey);
			if (cached) return cached;
			const loose = this.options.loose;
			const hr = loose ? re[t.HYPHENRANGELOOSE] : re[t.HYPHENRANGE];
			range = range.replace(hr, hyphenReplace(this.options.includePrerelease));
			debug("hyphen replace", range);
			range = trimComparatorWhitespace(range);
			debug("comparator trim", range);
			range = range.replace(re[t.TILDETRIM], tildeTrimReplace);
			debug("tilde trim", range);
			range = range.replace(re[t.CARETTRIM], caretTrimReplace);
			debug("caret trim", range);
			let rangeList = range.split(" ").map((comp) => parseComparator(comp, this.options)).join(" ").split(/\s+/).map((comp) => replaceGTE0(comp, this.options));
			if (loose) rangeList = rangeList.filter((comp) => {
				debug("loose invalid filter", comp, this.options);
				return !!comp.match(re[t.COMPARATORLOOSE]);
			});
			debug("range list", rangeList);
			const rangeMap = /* @__PURE__ */ new Map();
			const comparators = rangeList.map((comp) => new Comparator(comp, this.options));
			for (const comp of comparators) {
				if (isNullSet(comp)) return [comp];
				rangeMap.set(comp.value, comp);
			}
			if (rangeMap.size > 1 && rangeMap.has("")) rangeMap.delete("");
			const result = [...rangeMap.values()];
			cache.set(memoKey, result);
			return result;
		}
		intersects(range, options) {
			if (!(range instanceof Range)) throw new TypeError("a Range is required");
			return this.set.some((thisComparators) => {
				return isSatisfiable(thisComparators, options) && range.set.some((rangeComparators) => {
					return isSatisfiable(rangeComparators, options) && thisComparators.every((thisComparator) => {
						return rangeComparators.every((rangeComparator) => {
							return thisComparator.intersects(rangeComparator, options);
						});
					});
				});
			});
		}
		test(version) {
			if (!version) return false;
			if (typeof version === "string") try {
				version = new SemVer(version, this.options);
			} catch (er) {
				return false;
			}
			for (let i = 0; i < this.set.length; i++) if (testSet(this.set[i], version, this.options)) return true;
			return false;
		}
	};
	const cache = new (require_lrucache())();
	const parseOptions = require_parse_options();
	const Comparator = require_comparator();
	const debug = require_debug();
	const SemVer = require_semver$1();
	const trimComparatorWhitespace = require_trim_comparator_whitespace();
	const { safeRe: re, src, t, tildeTrimReplace, caretTrimReplace } = require_re();
	const { FLAG_INCLUDE_PRERELEASE, FLAG_LOOSE } = require_constants();
	const BUILDSTRIPRE = new RegExp(src[t.BUILD], "g");
	const isNullSet = (c) => c.value === "<0.0.0-0";
	const isAny = (c) => c.value === "";
	const isSatisfiable = (comparators, options) => {
		let result = true;
		const remainingComparators = comparators.slice();
		let testComparator = remainingComparators.pop();
		while (result && remainingComparators.length) {
			result = remainingComparators.every((otherComparator) => {
				return testComparator.intersects(otherComparator, options);
			});
			testComparator = remainingComparators.pop();
		}
		return result;
	};
	const parseComparator = (comp, options) => {
		comp = comp.replace(re[t.BUILD], "");
		debug("comp", comp, options);
		comp = replaceCarets(comp, options);
		debug("caret", comp);
		comp = replaceTildes(comp, options);
		debug("tildes", comp);
		comp = replaceXRanges(comp, options);
		debug("xrange", comp);
		comp = replaceStars(comp, options);
		debug("stars", comp);
		return comp;
	};
	const isX = (id) => !id || id.toLowerCase() === "x" || id === "*";
	const invalidXRangeOrder = (M, m, p) => isX(M) && !isX(m) || isX(m) && p && !isX(p);
	const replaceTildes = (comp, options) => {
		return comp.trim().split(/\s+/).map((c) => replaceTilde(c, options)).join(" ");
	};
	const replaceTilde = (comp, options) => {
		const r = options.loose ? re[t.TILDELOOSE] : re[t.TILDE];
		const z = options.includePrerelease ? "-0" : "";
		return comp.replace(r, (_, M, m, p, pr) => {
			debug("tilde", comp, _, M, m, p, pr);
			let ret;
			if (isX(M)) ret = "";
			else if (isX(m)) ret = `>=${M}.0.0${z} <${+M + 1}.0.0-0`;
			else if (isX(p)) ret = `>=${M}.${m}.0${z} <${M}.${+m + 1}.0-0`;
			else if (pr) {
				debug("replaceTilde pr", pr);
				ret = `>=${M}.${m}.${p}-${pr} <${M}.${+m + 1}.0-0`;
			} else ret = `>=${M}.${m}.${p} <${M}.${+m + 1}.0-0`;
			debug("tilde return", ret);
			return ret;
		});
	};
	const replaceCarets = (comp, options) => {
		return comp.trim().split(/\s+/).map((c) => replaceCaret(c, options)).join(" ");
	};
	const replaceCaret = (comp, options) => {
		debug("caret", comp, options);
		const r = options.loose ? re[t.CARETLOOSE] : re[t.CARET];
		const z = options.includePrerelease ? "-0" : "";
		return comp.replace(r, (_, M, m, p, pr) => {
			debug("caret", comp, _, M, m, p, pr);
			let ret;
			if (isX(M)) ret = "";
			else if (isX(m)) ret = `>=${M}.0.0${z} <${+M + 1}.0.0-0`;
			else if (isX(p)) {
				if (M === "0") ret = `>=${M}.${m}.0${z} <${M}.${+m + 1}.0-0`;
				else ret = `>=${M}.${m}.0${z} <${+M + 1}.0.0-0`;
			} else if (pr) {
				debug("replaceCaret pr", pr);
				if (M === "0") {
					if (m === "0") ret = `>=${M}.${m}.${p}-${pr} <${M}.${m}.${+p + 1}-0`;
					else ret = `>=${M}.${m}.${p}-${pr} <${M}.${+m + 1}.0-0`;
				} else ret = `>=${M}.${m}.${p}-${pr} <${+M + 1}.0.0-0`;
			} else {
				debug("no pr");
				if (M === "0") {
					if (m === "0") ret = `>=${M}.${m}.${p} <${M}.${m}.${+p + 1}-0`;
					else ret = `>=${M}.${m}.${p} <${M}.${+m + 1}.0-0`;
				} else ret = `>=${M}.${m}.${p} <${+M + 1}.0.0-0`;
			}
			debug("caret return", ret);
			return ret;
		});
	};
	const replaceXRanges = (comp, options) => {
		debug("replaceXRanges", comp, options);
		return comp.split(/\s+/).map((c) => replaceXRange(c, options)).join(" ");
	};
	const replaceXRange = (comp, options) => {
		comp = comp.trim();
		const r = options.loose ? re[t.XRANGELOOSE] : re[t.XRANGE];
		return comp.replace(r, (ret, gtlt, M, m, p, pr) => {
			debug("xRange", comp, ret, gtlt, M, m, p, pr);
			if (invalidXRangeOrder(M, m, p)) return comp;
			const xM = isX(M);
			const xm = xM || isX(m);
			const xp = xm || isX(p);
			const anyX = xp;
			if (gtlt === "=" && anyX) gtlt = "";
			pr = options.includePrerelease ? "-0" : "";
			if (xM) {
				if (gtlt === ">" || gtlt === "<") ret = "<0.0.0-0";
				else ret = "*";
			} else if (gtlt && anyX) {
				if (xm) m = 0;
				p = 0;
				if (gtlt === ">") {
					gtlt = ">=";
					if (xm) {
						M = +M + 1;
						m = 0;
						p = 0;
					} else {
						m = +m + 1;
						p = 0;
					}
				} else if (gtlt === "<=") {
					gtlt = "<";
					if (xm) M = +M + 1;
					else m = +m + 1;
				}
				if (gtlt === "<") pr = "-0";
				ret = `${gtlt + M}.${m}.${p}${pr}`;
			} else if (xm) ret = `>=${M}.0.0${pr} <${+M + 1}.0.0-0`;
			else if (xp) ret = `>=${M}.${m}.0${pr} <${M}.${+m + 1}.0-0`;
			debug("xRange return", ret);
			return ret;
		});
	};
	const replaceStars = (comp, options) => {
		debug("replaceStars", comp, options);
		return comp.trim().replace(re[t.STAR], "");
	};
	const replaceGTE0 = (comp, options) => {
		debug("replaceGTE0", comp, options);
		return comp.trim().replace(re[options.includePrerelease ? t.GTE0PRE : t.GTE0], "");
	};
	const hyphenReplace = (incPr) => ($0, from, fM, fm, fp, fpr, fb, to, tM, tm, tp, tpr) => {
		if (isX(fM)) from = "";
		else if (isX(fm)) from = `>=${fM}.0.0${incPr ? "-0" : ""}`;
		else if (isX(fp)) from = `>=${fM}.${fm}.0${incPr ? "-0" : ""}`;
		else if (fpr) from = `>=${from}`;
		else from = `>=${from}${incPr ? "-0" : ""}`;
		if (isX(tM)) to = "";
		else if (isX(tm)) to = `<${+tM + 1}.0.0-0`;
		else if (isX(tp)) to = `<${tM}.${+tm + 1}.0-0`;
		else if (tpr) to = `<=${tM}.${tm}.${tp}-${tpr}`;
		else if (incPr) to = `<${tM}.${tm}.${+tp + 1}-0`;
		else to = `<=${to}`;
		return `${from} ${to}`.trim();
	};
	const testSet = (set, version, options) => {
		for (let i = 0; i < set.length; i++) if (!set[i].test(version)) return false;
		if (version.prerelease.length && !options.includePrerelease) {
			for (let i = 0; i < set.length; i++) {
				debug(set[i].semver);
				if (set[i].semver === Comparator.ANY) continue;
				if (set[i].semver.prerelease.length > 0) {
					const allowed = set[i].semver;
					if (allowed.major === version.major && allowed.minor === version.minor && allowed.patch === version.patch) return true;
				}
			}
			return false;
		}
		return true;
	};
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/classes/comparator.js
var require_comparator = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const ANY = Symbol("SemVer ANY");
	module.exports = class Comparator {
		static get ANY() {
			return ANY;
		}
		constructor(comp, options) {
			options = parseOptions(options);
			if (comp instanceof Comparator) {
				if (comp.loose === !!options.loose) return comp;
				else comp = comp.value;
			}
			comp = comp.trim().split(/\s+/).join(" ");
			debug("comparator", comp, options);
			this.options = options;
			this.loose = !!options.loose;
			this.parse(comp);
			if (this.semver === ANY) this.value = "";
			else this.value = this.operator + this.semver.version;
			debug("comp", this);
		}
		parse(comp) {
			const r = this.options.loose ? re[t.COMPARATORLOOSE] : re[t.COMPARATOR];
			const m = comp.match(r);
			if (!m) throw new TypeError(`Invalid comparator: ${comp}`);
			this.operator = m[1] !== void 0 ? m[1] : "";
			if (this.operator === "=") this.operator = "";
			if (!m[2]) this.semver = ANY;
			else this.semver = new SemVer(m[2], this.options.loose);
		}
		toString() {
			return this.value;
		}
		test(version) {
			debug("Comparator.test", version, this.options.loose);
			if (this.semver === ANY || version === ANY) return true;
			if (typeof version === "string") try {
				version = new SemVer(version, this.options);
			} catch (er) {
				return false;
			}
			return cmp(version, this.operator, this.semver, this.options);
		}
		intersects(comp, options) {
			if (!(comp instanceof Comparator)) throw new TypeError("a Comparator is required");
			if (this.operator === "") {
				if (this.value === "") return true;
				return new Range(comp.value, options).test(this.value);
			} else if (comp.operator === "") {
				if (comp.value === "") return true;
				return new Range(this.value, options).test(comp.semver);
			}
			options = parseOptions(options);
			if (options.includePrerelease && (this.value === "<0.0.0-0" || comp.value === "<0.0.0-0")) return false;
			if (!options.includePrerelease && (this.value.startsWith("<0.0.0") || comp.value.startsWith("<0.0.0"))) return false;
			if (this.operator.startsWith(">") && comp.operator.startsWith(">")) return true;
			if (this.operator.startsWith("<") && comp.operator.startsWith("<")) return true;
			if (this.semver.version === comp.semver.version && this.operator.includes("=") && comp.operator.includes("=")) return true;
			if (cmp(this.semver, "<", comp.semver, options) && this.operator.startsWith(">") && comp.operator.startsWith("<")) return true;
			if (cmp(this.semver, ">", comp.semver, options) && this.operator.startsWith("<") && comp.operator.startsWith(">")) return true;
			return false;
		}
	};
	const parseOptions = require_parse_options();
	const { safeRe: re, t } = require_re();
	const cmp = require_cmp();
	const debug = require_debug();
	const SemVer = require_semver$1();
	const Range = require_range();
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/functions/satisfies.js
var require_satisfies = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const Range = require_range();
	const satisfies = (version, range, options) => {
		try {
			range = new Range(range, options);
		} catch (er) {
			return false;
		}
		return range.test(version);
	};
	module.exports = satisfies;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/ranges/to-comparators.js
var require_to_comparators = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const Range = require_range();
	const toComparators = (range, options) => new Range(range, options).set.map((comp) => comp.map((c) => c.value).join(" ").trim().split(" "));
	module.exports = toComparators;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/ranges/max-satisfying.js
var require_max_satisfying = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const SemVer = require_semver$1();
	const Range = require_range();
	const maxSatisfying = (versions, range, options) => {
		let max = null;
		let maxSV = null;
		let rangeObj = null;
		try {
			rangeObj = new Range(range, options);
		} catch (er) {
			return null;
		}
		versions.forEach((v) => {
			if (rangeObj.test(v)) {
				if (!max || maxSV.compare(v) === -1) {
					max = v;
					maxSV = new SemVer(max, options);
				}
			}
		});
		return max;
	};
	module.exports = maxSatisfying;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/ranges/min-satisfying.js
var require_min_satisfying = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const SemVer = require_semver$1();
	const Range = require_range();
	const minSatisfying = (versions, range, options) => {
		let min = null;
		let minSV = null;
		let rangeObj = null;
		try {
			rangeObj = new Range(range, options);
		} catch (er) {
			return null;
		}
		versions.forEach((v) => {
			if (rangeObj.test(v)) {
				if (!min || minSV.compare(v) === 1) {
					min = v;
					minSV = new SemVer(min, options);
				}
			}
		});
		return min;
	};
	module.exports = minSatisfying;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/ranges/min-version.js
var require_min_version = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const SemVer = require_semver$1();
	const Range = require_range();
	const gt = require_gt();
	const minVersion = (range, loose) => {
		range = new Range(range, loose);
		let minver = new SemVer("0.0.0");
		if (range.test(minver)) return minver;
		minver = new SemVer("0.0.0-0");
		if (range.test(minver)) return minver;
		minver = null;
		for (let i = 0; i < range.set.length; ++i) {
			const comparators = range.set[i];
			let setMin = null;
			comparators.forEach((comparator) => {
				const compver = new SemVer(comparator.semver.version);
				switch (comparator.operator) {
					case ">":
						if (compver.prerelease.length === 0) compver.patch++;
						else compver.prerelease.push(0);
						compver.raw = compver.format();
					case "":
					case ">=":
						if (!setMin || gt(compver, setMin)) setMin = compver;
						break;
					case "<":
					case "<=": break;
					/* istanbul ignore next */
					default: throw new Error(`Unexpected operation: ${comparator.operator}`);
				}
			});
			if (setMin && (!minver || gt(minver, setMin))) minver = setMin;
		}
		if (minver && range.test(minver)) return minver;
		return null;
	};
	module.exports = minVersion;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/ranges/valid.js
var require_valid = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const Range = require_range();
	const validRange = (range, options) => {
		try {
			return new Range(range, options).range || "*";
		} catch (er) {
			return null;
		}
	};
	module.exports = validRange;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/ranges/outside.js
var require_outside = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const SemVer = require_semver$1();
	const Comparator = require_comparator();
	const { ANY } = Comparator;
	const Range = require_range();
	const satisfies = require_satisfies();
	const gt = require_gt();
	const lt = require_lt();
	const lte = require_lte();
	const gte = require_gte();
	const outside = (version, range, hilo, options) => {
		version = new SemVer(version, options);
		range = new Range(range, options);
		let gtfn, ltefn, ltfn, comp, ecomp;
		switch (hilo) {
			case ">":
				gtfn = gt;
				ltefn = lte;
				ltfn = lt;
				comp = ">";
				ecomp = ">=";
				break;
			case "<":
				gtfn = lt;
				ltefn = gte;
				ltfn = gt;
				comp = "<";
				ecomp = "<=";
				break;
			default: throw new TypeError("Must provide a hilo val of \"<\" or \">\"");
		}
		if (satisfies(version, range, options)) return false;
		for (let i = 0; i < range.set.length; ++i) {
			const comparators = range.set[i];
			let high = null;
			let low = null;
			comparators.forEach((comparator) => {
				if (comparator.semver === ANY) comparator = new Comparator(">=0.0.0");
				high = high || comparator;
				low = low || comparator;
				if (gtfn(comparator.semver, high.semver, options)) high = comparator;
				else if (ltfn(comparator.semver, low.semver, options)) low = comparator;
			});
			if (high.operator === comp || high.operator === ecomp) return false;
			if ((!low.operator || low.operator === comp) && ltefn(version, low.semver)) return false;
			else if (low.operator === ecomp && ltfn(version, low.semver)) return false;
		}
		return true;
	};
	module.exports = outside;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/ranges/gtr.js
var require_gtr = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const outside = require_outside();
	const gtr = (version, range, options) => outside(version, range, ">", options);
	module.exports = gtr;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/ranges/ltr.js
var require_ltr = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const outside = require_outside();
	const ltr = (version, range, options) => outside(version, range, "<", options);
	module.exports = ltr;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/ranges/intersects.js
var require_intersects = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const Range = require_range();
	const intersects = (r1, r2, options) => {
		r1 = new Range(r1, options);
		r2 = new Range(r2, options);
		return r1.intersects(r2, options);
	};
	module.exports = intersects;
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/ranges/simplify.js
var require_simplify = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const satisfies = require_satisfies();
	const compare = require_compare();
	module.exports = (versions, range, options) => {
		const set = [];
		let first = null;
		let prev = null;
		const v = versions.sort((a, b) => compare(a, b, options));
		for (const version of v) if (satisfies(version, range, options)) {
			prev = version;
			if (!first) first = version;
		} else {
			if (prev) set.push([first, prev]);
			prev = null;
			first = null;
		}
		if (first) set.push([first, null]);
		const ranges = [];
		for (const [min, max] of set) if (min === max) ranges.push(min);
		else if (!max && min === v[0]) ranges.push("*");
		else if (!max) ranges.push(`>=${min}`);
		else if (min === v[0]) ranges.push(`<=${max}`);
		else ranges.push(`${min} - ${max}`);
		const simplified = ranges.join(" || ");
		const original = typeof range.raw === "string" ? range.raw : String(range);
		return simplified.length < original.length ? simplified : range;
	};
}));
// node_modules/.pnpm/semver@7.8.6/node_modules/semver/ranges/subset.js
var require_subset = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	const Range = require_range();
	const Comparator = require_comparator();
	const { ANY } = Comparator;
	const satisfies = require_satisfies();
	const compare = require_compare();
	const subset = (sub, dom, options = {}) => {
		if (sub === dom) return true;
		sub = new Range(sub, options);
		dom = new Range(dom, options);
		let sawNonNull = false;
		OUTER: for (const simpleSub of sub.set) {
			for (const simpleDom of dom.set) {
				const isSub = simpleSubset(simpleSub, simpleDom, options);
				sawNonNull = sawNonNull || isSub !== null;
				if (isSub) continue OUTER;
			}
			if (sawNonNull) return false;
		}
		return true;
	};
	const minimumVersionWithPreRelease = [new Comparator(">=0.0.0-0")];
	const minimumVersion = [new Comparator(">=0.0.0")];
	const simpleSubset = (sub, dom, options) => {
		if (sub === dom) return true;
		if (sub.length === 1 && sub[0].semver === ANY) {
			if (dom.length === 1 && dom[0].semver === ANY) return true;
			else if (options.includePrerelease) sub = minimumVersionWithPreRelease;
			else sub = minimumVersion;
		}
		if (dom.length === 1 && dom[0].semver === ANY) {
			if (options.includePrerelease) return true;
			else dom = minimumVersion;
		}
		const eqSet = /* @__PURE__ */ new Set();
		let gt, lt;
		for (const c of sub) if (c.operator === ">" || c.operator === ">=") gt = higherGT(gt, c, options);
		else if (c.operator === "<" || c.operator === "<=") lt = lowerLT(lt, c, options);
		else eqSet.add(c.semver);
		if (eqSet.size > 1) return null;
		let gtltComp;
		if (gt && lt) {
			gtltComp = compare(gt.semver, lt.semver, options);
			if (gtltComp > 0) return null;
			else if (gtltComp === 0 && (gt.operator !== ">=" || lt.operator !== "<=")) return null;
		}
		for (const eq of eqSet) {
			if (gt && !satisfies(eq, String(gt), options)) return null;
			if (lt && !satisfies(eq, String(lt), options)) return null;
			for (const c of dom) if (!satisfies(eq, String(c), options)) return false;
			return true;
		}
		let higher, lower;
		let hasDomLT, hasDomGT;
		let needDomLTPre = lt && !options.includePrerelease && lt.semver.prerelease.length ? lt.semver : false;
		let needDomGTPre = gt && !options.includePrerelease && gt.semver.prerelease.length ? gt.semver : false;
		if (needDomLTPre && needDomLTPre.prerelease.length === 1 && lt.operator === "<" && needDomLTPre.prerelease[0] === 0) needDomLTPre = false;
		for (const c of dom) {
			hasDomGT = hasDomGT || c.operator === ">" || c.operator === ">=";
			hasDomLT = hasDomLT || c.operator === "<" || c.operator === "<=";
			if (gt) {
				if (needDomGTPre) {
					if (c.semver.prerelease && c.semver.prerelease.length && c.semver.major === needDomGTPre.major && c.semver.minor === needDomGTPre.minor && c.semver.patch === needDomGTPre.patch) needDomGTPre = false;
				}
				if (c.operator === ">" || c.operator === ">=") {
					higher = higherGT(gt, c, options);
					if (higher === c && higher !== gt) return false;
				} else if (gt.operator === ">=" && !c.test(gt.semver)) return false;
			}
			if (lt) {
				if (needDomLTPre) {
					if (c.semver.prerelease && c.semver.prerelease.length && c.semver.major === needDomLTPre.major && c.semver.minor === needDomLTPre.minor && c.semver.patch === needDomLTPre.patch) needDomLTPre = false;
				}
				if (c.operator === "<" || c.operator === "<=") {
					lower = lowerLT(lt, c, options);
					if (lower === c && lower !== lt) return false;
				} else if (lt.operator === "<=" && !c.test(lt.semver)) return false;
			}
			if (!c.operator && (lt || gt) && gtltComp !== 0) return false;
		}
		if (gt && hasDomLT && !lt && gtltComp !== 0) return false;
		if (lt && hasDomGT && !gt && gtltComp !== 0) return false;
		if (needDomGTPre || needDomLTPre) return false;
		return true;
	};
	const higherGT = (a, b, options) => {
		if (!a) return b;
		const comp = compare(a.semver, b.semver, options);
		return comp > 0 ? a : comp < 0 ? b : b.operator === ">" && a.operator === ">=" ? b : a;
	};
	const lowerLT = (a, b, options) => {
		if (!a) return b;
		const comp = compare(a.semver, b.semver, options);
		return comp < 0 ? a : comp > 0 ? b : b.operator === "<" && a.operator === "<=" ? b : a;
	};
	module.exports = subset;
}));
// src/detection/package-manager.ts
var import_semver = (/* @__PURE__ */ __commonJSMin(((exports, module) => {
	const internalRe = require_re();
	const constants = require_constants();
	const SemVer = require_semver$1();
	const identifiers = require_identifiers();
	module.exports = {
		parse: require_parse(),
		valid: require_valid$1(),
		clean: require_clean(),
		inc: require_inc(),
		diff: require_diff(),
		major: require_major(),
		minor: require_minor(),
		patch: require_patch(),
		prerelease: require_prerelease(),
		compare: require_compare(),
		rcompare: require_rcompare(),
		compareLoose: require_compare_loose(),
		compareBuild: require_compare_build(),
		sort: require_sort(),
		rsort: require_rsort(),
		gt: require_gt(),
		lt: require_lt(),
		eq: require_eq(),
		neq: require_neq(),
		gte: require_gte(),
		lte: require_lte(),
		cmp: require_cmp(),
		coerce: require_coerce(),
		truncate: require_truncate(),
		Comparator: require_comparator(),
		Range: require_range(),
		satisfies: require_satisfies(),
		toComparators: require_to_comparators(),
		maxSatisfying: require_max_satisfying(),
		minSatisfying: require_min_satisfying(),
		minVersion: require_min_version(),
		validRange: require_valid(),
		outside: require_outside(),
		gtr: require_gtr(),
		ltr: require_ltr(),
		intersects: require_intersects(),
		simplifyRange: require_simplify(),
		subset: require_subset(),
		SemVer,
		re: internalRe.re,
		src: internalRe.src,
		tokens: internalRe.t,
		SEMVER_SPEC_VERSION: constants.SEMVER_SPEC_VERSION,
		RELEASE_TYPES: constants.RELEASE_TYPES,
		compareIdentifiers: identifiers.compareIdentifiers,
		rcompareIdentifiers: identifiers.rcompareIdentifiers
	};
})))();
const SUPPORTED_PMS = /* @__PURE__ */ new Set([
	"pnpm",
	"npm",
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
		remediation: "Supported package managers are: pnpm, npm, bun."
	});
	return {
		packageManager: name,
		version,
		raw: trimmed
	};
}
function validatePnpmVersion(version) {
	if (version === null) return;
	if (!(0, import_semver.valid)(version)) throw new PagesError({
		code: "UNSUPPORTED_PNPM_VERSION",
		stage: "package-manager",
		message: `Invalid pnpm version "${version}".`,
		remediation: "Specify a valid pnpm version (e.g. 12.0.0)."
	});
}
function validateBunVersion(version) {
	if (version === null) return;
	if (!(0, import_semver.valid)(version)) throw new PagesError({
		code: "UNSUPPORTED_BUN_VERSION",
		stage: "package-manager",
		message: `Invalid Bun version "${version}".`,
		remediation: `Specify a valid Bun version (e.g. 1.0.0).`
	});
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
function normalizeDevEnginesPackageManager(value) {
	if (typeof value === "string") return value;
	if (value && typeof value === "object" && value.name) return value.version ? `${value.name}@${value.version}` : value.name;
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
	const devEnginesPm = normalizeDevEnginesPackageManager(context.packageJson?.devEngines?.packageManager);
	if (explicitInput === "auto" && devEnginesPm && context.packageJson?.packageManager && devEnginesPm !== context.packageJson.packageManager) throw new PagesError({
		code: "PACKAGE_MANAGER_CONFLICT",
		stage: "package-manager",
		message: `Conflicting packageManager evidence: devEngines declares "${devEnginesPm}" but packageManager declares "${context.packageJson.packageManager}".`,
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
	const lockfileRoot = context.isMonorepoPackage ? context.monorepoRoot ?? context.workspaceRoot : context.projectDir;
	const lockfiles = findLockfiles(context.projectDir, lockfileRoot);
	const lockfilePms = [...new Set(lockfiles.map((l) => l.packageManager))];
	const lockfileSummary = lockfiles.map((l) => `${l.fileName} (${l.location})`).join(", ");
	const buildResult = (pm, version, source, warning) => {
		if (pm === "pnpm") validatePnpmVersion(version);
		else if (pm === "bun") validateBunVersion(version);
		const chosenLockfile = selectLockfileForPm(lockfiles, pm);
		return {
			packageManager: pm,
			version,
			source,
			lockfilePath: chosenLockfile?.filePath ?? null,
			lockfileName: chosenLockfile?.fileName ?? null,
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
		message: "Could not detect package manager: no packageManager field or supported lockfile (pnpm-lock.yaml, package-lock.json, bun.lock) was found.",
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
	["bun install", "bun"]
]);
function resolveInstallShorthand(command) {
	return INSTALL_SHORTHANDS.get(command.trim().replace(/\s+/g, " ")) ?? null;
}
function buildImmutableArgs(pm) {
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
		const immutable = buildImmutableArgs(shorthandPm);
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
	const immutable = buildImmutableArgs(detection.packageManager);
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
// src/setup/runtime.ts
function resolveRuntimeSetupPlan(runtime, packageManager) {
	const setupNode = packageManager !== null && (runtime.runtime === "node" || packageManager === "npm");
	const setupBun = runtime.runtime === "bun" || packageManager === "bun";
	return {
		setupNode,
		nodeVersion: runtime.version,
		setupBun,
		bunVersion: runtime.runtime === "bun" ? runtime.version : null
	};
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
function hasBuildScript(context) {
	const pkg = context.packageJson ?? context.workspaceRootPackageJson;
	return Boolean(pkg?.scripts?.build?.trim());
}
function tryDetectPackageManager(inputs, context) {
	if (!(hasProjectDependencies(context) || hasBuildScript(context) || inputs.packageManager !== "auto" || inputs.installCommand.toLowerCase() !== "auto")) return null;
	return detectPackageManager(context, inputs.packageManager);
}
async function main(env = process.env) {
	const logger = createLogger(env);
	const phase = parsePhase(env);
	const inputs = parseInputs(env);
	const context = resolveProjectContext(inputs, env);
	const runtimeDetection = detectRuntime(context, inputs.runtime, inputs.nodeVersion);
	const pmDetection = tryDetectPackageManager(inputs, context);
	if (pmDetection?.packageManager === "pnpm" && !pmDetection.version) throw new PagesError({
		code: "PNPM_VERSION_MISSING",
		stage: "package-manager",
		message: "pnpm was detected but no version was declared. pnpm/setup requires an explicit version.",
		remediation: "Declare pnpm with a version via the packageManager field (e.g. \"pnpm@10.0.0\") or devEngines.packageManager in package.json. pnpm/setup has no default version."
	});
	if (runtimeDetection.runtime === "bun" && pmDetection?.packageManager !== "bun" && pmDetection !== null) logger.warn(`Runtime is Bun but package manager is ${pmDetection.packageManager}. Bun will be used as runtime only.`);
	if (pmDetection?.warning) logger.warn(pmDetection.warning);
	const pagesEnv = readPagesEnv(env);
	if (phase === "detect") {
		const needsInstall = pmDetection ? inputs.installCommand.toLowerCase() !== "auto" || hasProjectDependencies(context) || Boolean(pmDetection.lockfilePath) : false;
		const needsNode = resolveRuntimeSetupPlan(runtimeDetection, pmDetection?.packageManager ?? null).setupNode;
		const cacheOutputs = {};
		if (needsInstall && pmDetection && pmDetection.lockfilePath) {
			const cacheRuntimeVersion = runtimeDetection.runtime === "node" ? runtimeDetection.version ?? process.versions.node : runtimeDetection.version ?? "bun";
			const keys = buildCacheKeys(pmDetection.packageManager, pmDetection.lockfilePath, cacheRuntimeVersion);
			cacheOutputs["cache-key"] = keys.key;
			cacheOutputs["cache-restore-keys"] = keys.restoreKeys.join("\n");
		}
		const nodeVersionForSetup = needsNode ? runtimeDetection.runtime === "node" ? runtimeDetection.version ?? "lts/*" : inputs.nodeVersion && inputs.nodeVersion !== "auto" ? inputs.nodeVersion : "lts/*" : "";
		setOutputs({
			runtime: runtimeDetection.runtime,
			"runtime-version": runtimeDetection.version ?? "",
			"node-version": nodeVersionForSetup,
			"bun-version": runtimeDetection.runtime === "bun" ? runtimeDetection.version ?? "" : "",
			"package-manager": pmDetection?.packageManager ?? "",
			"package-manager-version": pmDetection?.version ?? "",
			"should-cache": needsInstall && pmDetection ? "true" : "false",
			"working-directory": context.relativeWorkingDirectory,
			"needs-node": needsNode ? "true" : "false",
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
	const nodeVersionOutput = resolveRuntimeSetupPlan(runtimeDetection, pmDetection?.packageManager ?? null).setupNode ? runtimeDetection.runtime === "node" ? runtimeDetection.version ?? process.versions.node : process.versions.node : "";
	setOutputs({
		"output-dir": validation.relativeToWorkspace,
		"package-manager": pmDetection?.packageManager ?? "",
		"node-version": nodeVersionOutput,
		runtime: runtimeDetection.runtime,
		"runtime-version": runtimeDetection.version ?? ""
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
