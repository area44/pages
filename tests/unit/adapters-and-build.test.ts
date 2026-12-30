import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveProjectContext } from "../../src/project/context.js";
import { detectPrimaryFramework } from "../../src/detection/framework.js";
import { resolveBuildPlan } from "../../src/detection/build.js";
import { PagesError } from "../../src/core/errors.js";

const tempDirs: string[] = [];

function makeProject(files: Record<string, string>) {
  const ws = mkdtempSync(join(tmpdir(), "area44-pages-build-"));
  tempDirs.push(ws);
  for (const [relPath, content] of Object.entries(files)) {
    const full = join(ws, relPath);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content, "utf8");
  }
  return resolveProjectContext({ workingDirectory: "." }, { GITHUB_WORKSPACE: ws });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("framework adapters", () => {
  it("detects Vite and custom literal outDir", () => {
    const ctx = makeProject({
      "package.json": JSON.stringify({ devDependencies: { vite: "^6.0.0" } }),
      "vite.config.ts": `export default { build: { outDir: 'web-dist' } };`,
    });
    const fw = detectPrimaryFramework(ctx);
    expect(fw?.id).toBe("vite");
    expect(fw?.supported).toBe(true);
    expect(fw?.defaultOutputDir).toBe("web-dist");
  });

  it("detects Astro static and rejects output: 'server'", () => {
    const staticCtx = makeProject({
      "package.json": JSON.stringify({ dependencies: { astro: "^5.0.0" } }),
      "astro.config.mjs": `export default { output: 'static', outDir: './public-site' };`,
    });
    expect(detectPrimaryFramework(staticCtx)?.supported).toBe(true);
    expect(detectPrimaryFramework(staticCtx)?.defaultOutputDir).toBe("public-site");

    const ssrCtx = makeProject({
      "package.json": JSON.stringify({ dependencies: { astro: "^5.0.0" } }),
      "astro.config.mjs": `export default { output: 'server' };`,
    });
    expect(detectPrimaryFramework(ssrCtx)?.supported).toBe(false);
    expect(() => resolveBuildPlan(ssrCtx, "pnpm", "auto", "auto")).toThrowError(/server-rendered/);
  });

  it("detects Angular application builder outputPath and rejects SSR", () => {
    const appCtx = makeProject({
      "package.json": JSON.stringify({ dependencies: { "@angular/core": "^19.0.0" } }),
      "angular.json": JSON.stringify({
        projects: {
          demo: {
            projectType: "application",
            architect: {
              build: {
                builder: "@angular/build:application",
                options: { outputPath: "dist/demo" },
              },
            },
          },
        },
      }),
    });
    const fw = detectPrimaryFramework(appCtx);
    expect(fw?.id).toBe("angular");
    expect(fw?.defaultOutputDir).toBe("dist/demo/browser");

    const ssrCtx = makeProject({
      "package.json": JSON.stringify({ dependencies: { "@angular/core": "^19.0.0" } }),
      "angular.json": JSON.stringify({
        projects: {
          demo: {
            projectType: "application",
            architect: {
              build: {
                builder: "@angular/build:application",
                options: { outputMode: "server" },
              },
            },
          },
        },
      }),
    });
    expect(detectPrimaryFramework(ssrCtx)?.supported).toBe(false);
  });

  it("prioritizes SvelteKit over Vite and requires adapter-static", () => {
    const staticCtx = makeProject({
      "package.json": JSON.stringify({
        devDependencies: {
          vite: "^6.0.0",
          "@sveltejs/kit": "^2.0.0",
          "@sveltejs/adapter-static": "^3.0.0",
        },
      }),
      "vite.config.ts": "export default {};",
      "svelte.config.js": `import adapter from '@sveltejs/adapter-static'; export default { kit: { adapter: adapter({ pages: 'build' }) } };`,
    });
    const fw = detectPrimaryFramework(staticCtx);
    expect(fw?.id).toBe("sveltekit");
    expect(fw?.supported).toBe(true);
    expect(fw?.defaultOutputDir).toBe("build");

    const autoAdapterCtx = makeProject({
      "package.json": JSON.stringify({
        devDependencies: {
          vite: "^6.0.0",
          "@sveltejs/kit": "^2.0.0",
          "@sveltejs/adapter-auto": "^3.0.0",
        },
      }),
      "svelte.config.js": `import adapter from '@sveltejs/adapter-auto'; export default { kit: { adapter: adapter() } };`,
    });
    expect(detectPrimaryFramework(autoAdapterCtx)?.supported).toBe(false);
  });

  it("supports Nuxt static generation and rejects server Nitro presets", () => {
    const staticCtx = makeProject({
      "package.json": JSON.stringify({ dependencies: { nuxt: "^3.14.0" } }),
      "nuxt.config.ts": "export default defineNuxtConfig({});",
    });
    const fw = detectPrimaryFramework(staticCtx);
    expect(fw?.id).toBe("nuxt");
    expect(fw?.defaultBuildCommand).toBe("nuxt generate");
    expect(fw?.defaultOutputDir).toBe(".output/public");

    const ssrCtx = makeProject({
      "package.json": JSON.stringify({ dependencies: { nuxt: "^3.14.0" } }),
      "nuxt.config.ts": `export default defineNuxtConfig({ nitro: { preset: 'node-server' } });`,
    });
    expect(detectPrimaryFramework(ssrCtx)?.supported).toBe(false);
  });

  it("requires Next.js output: 'export' and rejects SSR/standalone", () => {
    const exportCtx = makeProject({
      "package.json": JSON.stringify({ dependencies: { next: "^15.0.0" } }),
      "next.config.mjs": `export default { output: 'export' };`,
    });
    expect(detectPrimaryFramework(exportCtx)?.supported).toBe(true);
    expect(detectPrimaryFramework(exportCtx)?.defaultOutputDir).toBe("out");

    const ssrCtx = makeProject({
      "package.json": JSON.stringify({
        scripts: { build: "next build" },
        dependencies: { next: "^15.0.0" },
      }),
      "next.config.mjs": `export default {};`,
    });
    expect(detectPrimaryFramework(ssrCtx)?.supported).toBe(false);
    expect(() => resolveBuildPlan(ssrCtx, "npm", "auto", "auto")).toThrowError(/output: 'export'/);
  });

  it("handles plain static directories and rejects ambiguous candidates", () => {
    const singleCtx = makeProject({ "public/index.html": "<h1>Hello</h1>" });
    const singlePlan = resolveBuildPlan(singleCtx, null, "auto", "auto");
    expect(singlePlan.source).toBe("static-no-build");
    expect(singlePlan.requiresExecution).toBe(false);
    expect(singlePlan.defaultOutputDir).toBe("public");

    const multiCtx = makeProject({
      "public/index.html": "<h1>A</h1>",
      "docs/index.html": "<h1>B</h1>",
    });
    expect(() => resolveBuildPlan(multiCtx, null, "auto", "auto")).toThrowError(PagesError);
    // Explicit output-dir disambiguates.
    expect(resolveBuildPlan(multiCtx, null, "auto", "docs").source).toBe("static-no-build");
  });
});

describe("resolveBuildPlan precedence", () => {
  it("prefers explicit build-command > package script > framework adapter", () => {
    const ctx = makeProject({
      "package.json": JSON.stringify({
        scripts: { build: "vite build --mode prod" },
        devDependencies: { vite: "^6.0.0" },
      }),
      "vite.config.ts": "export default {};",
    });

    const explicitPlan = resolveBuildPlan(ctx, "pnpm", "echo custom", "auto");
    expect(explicitPlan.source).toBe("explicit");
    expect(explicitPlan.shellCommand).toBe("echo custom");
    expect(explicitPlan.defaultOutputDir).toBe("dist");

    const scriptPlan = resolveBuildPlan(ctx, "pnpm", "auto", "auto");
    expect(scriptPlan.source).toBe("package-script");
    expect(scriptPlan.args).toEqual(["run", "build"]);

    const adapterOnlyCtx = makeProject({
      "package.json": JSON.stringify({ devDependencies: { vite: "^6.0.0" } }),
      "vite.config.ts": "export default {};",
    });
    const adapterPlan = resolveBuildPlan(adapterOnlyCtx, "npm", "auto", "auto");
    expect(adapterPlan.source).toBe("framework-adapter");
    expect(adapterPlan.args).toEqual(["exec", "--", "vite", "build"]);
  });
});
