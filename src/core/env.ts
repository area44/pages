import { exportEnv } from "@/src/core/outputs.js";
import { PagesError } from "@/src/core/errors.js";
import type { PagesEnv } from "@/src/types/index.js";

const ENV_BASE = "PAGES_BASE";
const ENV_URL = "PAGES_URL";

function normalizeBasePath(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed === "" || trimmed === "/") {
    return "/";
  }
  const withLeading = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return withLeading.endsWith("/") ? withLeading : `${withLeading}/`;
}

function isValidBasePath(value: string): boolean {
  if (!value.startsWith("/")) {
    return false;
  }
  if (value.includes("..") || value.includes("\\") || value.includes("://")) {
    return false;
  }
  return true;
}

function isValidUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function readPagesEnv(env: NodeJS.ProcessEnv = process.env): PagesEnv {
  const baseRaw = env[ENV_BASE];
  const urlRaw = env[ENV_URL];

  const base = baseRaw === undefined || baseRaw === "" ? null : normalizeBasePath(baseRaw);
  const url = urlRaw === undefined || urlRaw === "" ? null : urlRaw.trim();

  if (base !== null && !isValidBasePath(base)) {
    throw new PagesError({
      code: "INVALID_PAGES_BASE",
      stage: "environment",
      message: `Invalid ${ENV_BASE} "${base}". Must be a URL path starting with "/", such as "/" or "/repo/".`,
      remediation: `Set ${ENV_BASE} to a clean URL path prefix (e.g. "/", "/my-repo/").`,
    });
  }

  if (url !== null && !isValidUrl(url)) {
    throw new PagesError({
      code: "INVALID_PAGES_URL",
      stage: "environment",
      message: `Invalid ${ENV_URL} "${url}". Must be a valid http:// or https:// URL.`,
      remediation: `Set ${ENV_URL} to a valid origin (e.g. "https://owner.github.io").`,
    });
  }

  return { base, url };
}

export function buildPagesEnv(env: PagesEnv): Record<string, string> {
  const vars: Record<string, string> = {};
  if (env.base !== null) {
    vars[ENV_BASE] = env.base;
  }
  if (env.url !== null) {
    vars[ENV_URL] = env.url;
  }
  return vars;
}

export function exportPagesEnv(env: PagesEnv, targetEnv: NodeJS.ProcessEnv = process.env): void {
  const vars = buildPagesEnv(env);
  if (Object.keys(vars).length > 0) {
    exportEnv(vars, targetEnv);
  }
}
