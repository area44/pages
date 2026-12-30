import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const repoRoot = resolve(import.meta.dirname, "..", "..");
const bundlePath = join(repoRoot, "dist", "index.js");
const fixturesRoot = join(repoRoot, "tests", "fixtures");

const tempDirs: string[] = [];

function makeTempDir(prefix = "area44-pages-int-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function copyFixture(name: string): string {
  const target = makeTempDir(`area44-pages-${name}-`);
  cpSync(join(fixturesRoot, name), target, { recursive: true });
  return target;
}

function parseOutputs(filePath: string): Record<string, string> {
  if (!existsSync(filePath)) {
    return {};
  }
  const content = readFileSync(filePath, "utf8");
  const result: Record<string, string> = {};
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!line) continue;
    const heredoc = /^([A-Za-z0-9_-]+)<<(.+)$/.exec(line);
    if (heredoc) {
      const key = heredoc[1]!;
      const delim = heredoc[2]!;
      const buf: string[] = [];
      i += 1;
      while (i < lines.length && lines[i] !== delim) {
        buf.push(lines[i]!);
        i += 1;
      }
      result[key] = buf.join("\n");
      continue;
    }
    const eq = line.indexOf("=");
    if (eq > 0) {
      result[line.slice(0, eq)] = line.slice(eq + 1);
    }
  }
  return result;
}

function runBundle(workspace: string, extraEnv: Record<string, string> = {}) {
  const outDir = makeTempDir("area44-pages-gh-");
  const outputFile = join(outDir, "output");
  const envFile = join(outDir, "env");
  writeFileSync(outputFile, "", "utf8");
  writeFileSync(envFile, "", "utf8");

  const proc = spawnSync(process.execPath, [bundlePath], {
    cwd: workspace,
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      GITHUB_WORKSPACE: workspace,
      GITHUB_OUTPUT: outputFile,
      GITHUB_ENV: envFile,
      GITHUB_ACTIONS: "true",
      ...extraEnv,
    },
    encoding: "utf8",
  });

  return {
    status: proc.status,
    stdout: proc.stdout,
    stderr: proc.stderr,
    outputs: parseOutputs(outputFile),
    envVars: parseOutputs(envFile),
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("bundled dist/index.js integration", () => {
  it("builds and validates a plain static HTML site with no package.json", () => {
    const ws = copyFixture("static-site");
    const res = runBundle(ws, {
      PAGES_BASE: "/static-demo/",
      PAGES_URL: "https://area44.github.io",
    });

    expect(res.status).toBe(0);
    expect(res.outputs["output-dir"]).toBe("public");
    expect(res.outputs["package-manager"]).toBe("");
    expect(res.outputs["runtime"]).toBe("node");
    expect(res.envVars.PAGES_BASE).toBe("/static-demo/");
    expect(res.envVars.PAGES_URL).toBe("https://area44.github.io");
  });

  it("installs with npm ci, runs build script, and propagates PAGES_BASE", () => {
    const ws = copyFixture("vite-npm");
    const res = runBundle(ws, {
      INPUT_OUTPUT_DIR: "dist",
      PAGES_BASE: "/vite-demo/",
      PAGES_URL: "https://area44.github.io",
    });

    expect(res.status).toBe(0);
    expect(res.outputs["output-dir"]).toBe("dist");
    expect(res.outputs["package-manager"]).toBe("npm");
    expect(res.envVars.PAGES_BASE).toBe("/vite-demo/");
    expect(res.envVars.PAGES_URL).toBe("https://area44.github.io");
    expect(readFileSync(join(ws, "dist", "index.html"), "utf8")).toContain(
      'data-base="/vite-demo/"',
    );
  });

  it("builds monorepo package using root pnpm-lock.yaml and packageManager field", () => {
    const ws = copyFixture("monorepo-pnpm");

    const detectRes = runBundle(ws, {
      ACTION_PHASE: "detect",
      INPUT_WORKING_DIRECTORY: "apps/web",
      INPUT_OUTPUT_DIR: "dist",
    });
    expect(detectRes.status).toBe(0);
    expect(detectRes.outputs["package-manager"]).toBe("pnpm");
    expect(detectRes.outputs["package-manager-version"]).toBe("12.21.0");
    expect(detectRes.outputs["should-cache"]).toBe("true");

    const buildRes = runBundle(ws, {
      ACTION_PHASE: "build",
      INPUT_WORKING_DIRECTORY: "apps/web",
      INPUT_OUTPUT_DIR: "dist",
      PAGES_BASE: "/",
      PAGES_URL: "https://area44.github.io",
    });
    expect(buildRes.status).toBe(0);
    expect(buildRes.outputs["output-dir"]).toBe("apps/web/dist");
    expect(buildRes.outputs["package-manager"]).toBe("pnpm");
    expect(buildRes.envVars.PAGES_BASE).toBe("/");
    expect(buildRes.envVars.PAGES_URL).toBe("https://area44.github.io");
    expect(readFileSync(join(ws, "apps", "web", "dist", "index.html"), "utf8")).toContain(
      'data-base="/"',
    );
  });

  it("fails fast on unsupported Next.js SSR fixture and writes no outputs", () => {
    const ws = copyFixture("nextjs-ssr");
    const res = runBundle(ws);

    expect(res.status).toBe(1);
    expect(res.stdout + res.stderr).toContain("COMMAND_FAILED");
    expect(res.outputs).toEqual({});
  });

  it("executes a failing build command exactly once with no retry", () => {
    const ws = makeTempDir("area44-pages-noretry-");
    const counterFile = join(ws, "attempts.txt");
    writeFileSync(
      join(ws, "package.json"),
      JSON.stringify({ name: "retry-test", private: true }),
      "utf8",
    );
    writeFileSync(join(ws, "package-lock.json"), JSON.stringify({ lockfileVersion: 3 }), "utf8");

    const res = runBundle(ws, {
      INPUT_INSTALL_COMMAND: "echo skip-install",
      INPUT_BUILD_COMMAND: `node -e "const fs=require('fs');fs.appendFileSync('${counterFile.replaceAll("\\", "\\\\")}','x');process.exit(42)"`,
      INPUT_OUTPUT_DIR: "dist",
    });

    expect(res.status).toBe(1);
    expect(readFileSync(counterFile, "utf8")).toBe("x");
    expect(res.stdout + res.stderr).toContain("No alternative build command was attempted");
    expect(res.outputs).toEqual({});
  });

  it("redacts secret environment variables printed by build output", () => {
    const ws = makeTempDir("area44-pages-secret-");
    const secret = "super_sensitive_token_987654321";
    mkdirSync(join(ws, "dist"), { recursive: true });
    writeFileSync(join(ws, "dist", "index.html"), "<h1>ok</h1>", "utf8");

    const res = runBundle(ws, {
      INPUT_BUILD_COMMAND: `node -e "console.log('leaked=' + process.env.DEPLOY_API_TOKEN)"`,
      INPUT_OUTPUT_DIR: "dist",
      DEPLOY_API_TOKEN: secret,
    });

    expect(res.status).toBe(0);
    expect(res.stdout + res.stderr).not.toContain(secret);
    expect(res.stdout + res.stderr).toContain("leaked=***");
  });

  it("builds with Yarn Berry using immutable lockfile", () => {
    const ws = copyFixture("yarn-berry");
    const res = runBundle(ws, {
      INPUT_OUTPUT_DIR: "dist",
      INPUT_INSTALL_COMMAND: "yarn install",
      PAGES_BASE: "/yarn-demo/",
    });
    expect(res.status).toBe(0);
    expect(res.outputs["output-dir"]).toBe("dist");
    expect(res.outputs["package-manager"]).toBe("yarn");
    expect(readFileSync(join(ws, "dist", "index.html"), "utf8")).toContain("Built with Yarn");
  });

  it("builds with Node pnpm using frozen lockfile", () => {
    const ws = copyFixture("node-pnpm");
    const res = runBundle(ws, {
      INPUT_OUTPUT_DIR: "dist",
      INPUT_INSTALL_COMMAND: "pnpm install",
      PAGES_BASE: "/pnpm-demo/",
    });
    expect(res.status).toBe(0);
    expect(res.outputs["output-dir"]).toBe("dist");
    expect(res.outputs["package-manager"]).toBe("pnpm");
    expect(readFileSync(join(ws, "dist", "index.html"), "utf8")).toContain("Built with pnpm");
  });

  it("detects package manager as bun from packageManager field", () => {
    const ws = copyFixture("bun-app");
    const detectRes = runBundle(ws, {
      ACTION_PHASE: "detect",
      INPUT_OUTPUT_DIR: "dist",
    });
    expect(detectRes.status).toBe(0);
    expect(detectRes.outputs["runtime"]).toBe("node");
    expect(detectRes.outputs["package-manager"]).toBe("bun");
  });

  it("fails on conflicting package manager evidence", () => {
    const ws = copyFixture("conflicting-config");
    const res = runBundle(ws, {
      INPUT_OUTPUT_DIR: "dist",
    });
    expect(res.status).toBe(1);
    expect(res.stdout + res.stderr).toContain("Conflicting package manager");
    expect(res.outputs).toEqual({});
  });

  it("fails on multiple lockfiles", () => {
    const ws = copyFixture("multiple-lockfiles");
    const res = runBundle(ws, {
      INPUT_OUTPUT_DIR: "dist",
    });
    expect(res.status).toBe(1);
    expect(res.stdout + res.stderr).toContain("Multiple package manager lockfiles");
    expect(res.outputs).toEqual({});
  });

  it("fails when no package manager is detectable", () => {
    const ws = copyFixture("missing-config");
    const res = runBundle(ws, {
      INPUT_OUTPUT_DIR: "dist",
    });
    expect(res.status).toBe(1);
    expect(res.stdout + res.stderr).toContain("Could not detect package manager");
    expect(res.outputs).toEqual({});
  });

  it("rejects hostile output-dir traversal before writing success outputs", () => {
    const ws = copyFixture("static-site");
    const res = runBundle(ws, { INPUT_OUTPUT_DIR: "../../etc" });

    expect(res.status).toBe(1);
    expect(res.stdout + res.stderr).toContain("PATH_ESCAPE");
    expect(res.outputs).toEqual({});
  });

  it("fails when PAGES_BASE is invalid", () => {
    const ws = copyFixture("static-site");
    const res = runBundle(ws, { PAGES_BASE: "/../secret" });

    expect(res.status).toBe(1);
    expect(res.stdout + res.stderr).toContain("INVALID_PAGES_BASE");
    expect(res.outputs).toEqual({});
  });

  it("fails when PAGES_URL is invalid", () => {
    const ws = copyFixture("static-site");
    const res = runBundle(ws, { PAGES_URL: "not-a-url" });

    expect(res.status).toBe(1);
    expect(res.stdout + res.stderr).toContain("INVALID_PAGES_URL");
    expect(res.outputs).toEqual({});
  });
});
