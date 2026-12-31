import type { FrameworkMatch, ProjectContext } from "@/src/types/index.js";
import {
  findConfigFile,
  hasDependency,
  matchQuotedProperty,
  readTextSafe,
  sanitizeStaticOutputDir,
  type FrameworkAdapter,
} from "@/src/adapters/types.js";

const SVELTE_CONFIGS = [
  "svelte.config.js",
  "svelte.config.ts",
  "svelte.config.mjs",
  "svelte.config.cjs",
];

const NON_STATIC_ADAPTERS = [
  "@sveltejs/adapter-node",
  "@sveltejs/adapter-auto",
  "@sveltejs/adapter-vercel",
  "@sveltejs/adapter-netlify",
  "@sveltejs/adapter-cloudflare",
  "@sveltejs/adapter-cloudflare-workers",
];

export const sveltekitAdapter: FrameworkAdapter = {
  id: "sveltekit",
  detect(context: ProjectContext): FrameworkMatch | null {
    const hasKit = hasDependency(context, "@sveltejs/kit");
    const configPath = findConfigFile(context, SVELTE_CONFIGS);
    if (!hasKit || !configPath) {
      return null;
    }

    const content = readTextSafe(configPath) ?? "";
    const hasStaticAdapterDep = hasDependency(context, "@sveltejs/adapter-static");
    const importsStaticAdapter = content.includes("@sveltejs/adapter-static");

    const nonStaticInConfig = NON_STATIC_ADAPTERS.find((pkg) => content.includes(pkg));
    if (nonStaticInConfig || !hasStaticAdapterDep || !importsStaticAdapter) {
      return {
        id: "sveltekit",
        confidence: "high",
        defaultBuildCommand: null,
        defaultOutputDir: null,
        supported: false,
        reason: nonStaticInConfig
          ? `Detected SvelteKit using non-static adapter "${nonStaticInConfig}".`
          : "Detected SvelteKit without @sveltejs/adapter-static configured.",
        unsupportedReason:
          "SvelteKit requires @sveltejs/adapter-static for static website output. Server/auto adapters are not supported.",
        remediation:
          "Install and configure @sveltejs/adapter-static in svelte.config.js with prerendering enabled.",
      };
    }

    const pagesDir = sanitizeStaticOutputDir(matchQuotedProperty(content, "pages"));

    return {
      id: "sveltekit",
      confidence: "high",
      defaultBuildCommand: "vite build",
      defaultOutputDir: pagesDir ?? "build",
      supported: true,
      reason: "Detected SvelteKit configured with @sveltejs/adapter-static.",
    };
  },
};
