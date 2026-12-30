import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ActionInputs, BasePathResolution, ProjectContext, SiteType } from "../types/index.js";

export function normalizeBasePath(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed === "" || trimmed === "/") {
    return "/";
  }
  const withLeading = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return withLeading.endsWith("/") ? withLeading : `${withLeading}/`;
}

function hasCustomDomainCname(context: ProjectContext): boolean {
  const candidates = [
    join(context.projectDir, "CNAME"),
    join(context.projectDir, "public", "CNAME"),
    join(context.workspaceRoot, "CNAME"),
  ];
  for (const filePath of candidates) {
    if (!existsSync(filePath)) {
      continue;
    }
    try {
      const content = readFileSync(filePath, "utf8").trim();
      if (content.length > 0 && !content.includes("\n")) {
        return true;
      }
    } catch {
      // Ignore unreadable CNAME files.
    }
  }
  return false;
}

function parseGitHubRepository(raw: string | undefined): { owner: string; repo: string } | null {
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  const match = /^([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)$/.exec(trimmed);
  if (!match) {
    return null;
  }
  return { owner: match[1]!, repo: match[2]! };
}

function isUserOrOrgSiteRepo(owner: string, repo: string): boolean {
  return repo.toLowerCase() === `${owner.toLowerCase()}.github.io`;
}

export function resolveBasePath(
  inputs: Pick<ActionInputs, "basePath" | "siteType">,
  context: ProjectContext,
  env: NodeJS.ProcessEnv = process.env,
): BasePathResolution {
  const explicitSiteType: SiteType | null = inputs.siteType === "auto" ? null : inputs.siteType;

  // 1. Explicit base-path always takes precedence.
  if (inputs.basePath.toLowerCase() !== "auto") {
    const normalized = normalizeBasePath(inputs.basePath);
    let siteType: SiteType | null = explicitSiteType;
    if (!siteType) {
      const parsed = parseGitHubRepository(env.GITHUB_REPOSITORY);
      if (parsed) {
        siteType = isUserOrOrgSiteRepo(parsed.owner, parsed.repo) ? "user" : "project";
      }
    }
    return {
      basePath: normalized,
      siteType,
      source: "explicit",
      warning: null,
    };
  }

  // 2. Custom domain CNAME uses root path.
  if (hasCustomDomainCname(context)) {
    return {
      basePath: "/",
      siteType: explicitSiteType ?? "project",
      source: "custom-domain",
      warning: null,
    };
  }

  // 3. Explicit user site type always uses "/".
  if (explicitSiteType === "user") {
    return {
      basePath: "/",
      siteType: "user",
      source: "github-repository",
      warning: null,
    };
  }

  // 4. Derive from GITHUB_REPOSITORY when reliable.
  const parsed = parseGitHubRepository(env.GITHUB_REPOSITORY);
  if (!parsed) {
    return {
      basePath: null,
      siteType: explicitSiteType,
      source: "unresolved",
      warning:
        explicitSiteType === "project"
          ? 'site-type is "project" but GITHUB_REPOSITORY is unavailable; base-path remains unresolved.'
          : null,
    };
  }

  if (explicitSiteType === "project") {
    return {
      basePath: normalizeBasePath(`/${parsed.repo}/`),
      siteType: "project",
      source: "github-repository",
      warning: null,
    };
  }

  if (isUserOrOrgSiteRepo(parsed.owner, parsed.repo)) {
    return {
      basePath: "/",
      siteType: "user",
      source: "github-repository",
      warning: null,
    };
  }

  return {
    basePath: normalizeBasePath(`/${parsed.repo}/`),
    siteType: "project",
    source: "github-repository",
    warning: null,
  };
}

export function buildBasePathEnv(resolution: BasePathResolution): Record<string, string> {
  const vars: Record<string, string> = {};
  if (resolution.basePath !== null) {
    vars.PAGES_BASE_PATH = resolution.basePath;
  }
  if (resolution.siteType !== null) {
    vars.PAGES_SITE_TYPE = resolution.siteType;
  }
  return vars;
}
