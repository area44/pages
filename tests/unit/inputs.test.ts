import { describe, expect, it } from "vitest";
import { parseInputs, parsePhase } from "../../src/core/inputs.js";
import { PagesError } from "../../src/core/errors.js";

describe("parseInputs", () => {
  it("returns documented defaults when env vars are unset", () => {
    const inputs = parseInputs({});
    expect(inputs).toEqual({
      nodeVersion: "lts/*",
      packageManager: "auto",
      installCommand: "auto",
      buildCommand: "auto",
      outputDir: "auto",
      workingDirectory: ".",
      cache: true,
      siteType: "auto",
      basePath: "auto",
    });
  });

  it("parses valid explicit inputs", () => {
    const inputs = parseInputs({
      INPUT_NODE_VERSION: "22.12.0",
      INPUT_PACKAGE_MANAGER: "PNPM",
      INPUT_INSTALL_COMMAND: "pnpm install",
      INPUT_BUILD_COMMAND: "pnpm run build:docs",
      INPUT_OUTPUT_DIR: "docs-dist",
      INPUT_WORKING_DIRECTORY: "apps/web",
      INPUT_CACHE: "false",
      INPUT_SITE_TYPE: "PROJECT",
      INPUT_BASE_PATH: "/my-site/",
    });
    expect(inputs).toEqual({
      nodeVersion: "22.12.0",
      packageManager: "pnpm",
      installCommand: "pnpm install",
      buildCommand: "pnpm run build:docs",
      outputDir: "docs-dist",
      workingDirectory: "apps/web",
      cache: false,
      siteType: "project",
      basePath: "/my-site/",
    });
  });

  it("rejects invalid package-manager", () => {
    expect(() => parseInputs({ INPUT_PACKAGE_MANAGER: "pip" })).toThrowError(PagesError);
  });

  it("rejects invalid cache boolean", () => {
    expect(() => parseInputs({ INPUT_CACHE: "yes" })).toThrowError(/INVALID_CACHE|Invalid cache/);
  });

  it("rejects invalid site-type", () => {
    expect(() => parseInputs({ INPUT_SITE_TYPE: "custom-server" })).toThrowError(PagesError);
  });

  it("rejects unsafe base-path values", () => {
    expect(() => parseInputs({ INPUT_BASE_PATH: "repo/" })).toThrowError(PagesError);
    expect(() => parseInputs({ INPUT_BASE_PATH: "/../secret" })).toThrowError(PagesError);
    expect(() => parseInputs({ INPUT_BASE_PATH: "https://example.com/" })).toThrowError(PagesError);
    expect(() => parseInputs({ INPUT_BASE_PATH: "/foo\\bar" })).toThrowError(PagesError);
  });

  it("rejects control characters and null bytes", () => {
    expect(() => parseInputs({ INPUT_OUTPUT_DIR: "dist\nrm -rf /" })).toThrowError(PagesError);
    expect(() => parseInputs({ INPUT_BUILD_COMMAND: "build\0evil" })).toThrowError(PagesError);
  });
});

describe("parsePhase", () => {
  it("defaults to full", () => {
    expect(parsePhase({})).toBe("full");
    expect(parsePhase({ ACTION_PHASE: "" })).toBe("full");
  });

  it("accepts documented phases", () => {
    expect(parsePhase({ ACTION_PHASE: "prepare" })).toBe("prepare");
    expect(parsePhase({ ACTION_PHASE: "cache-path" })).toBe("cache-path");
    expect(parsePhase({ ACTION_PHASE: "build" })).toBe("build");
  });

  it("rejects unknown phases", () => {
    expect(() => parsePhase({ ACTION_PHASE: "deploy" })).toThrowError(PagesError);
  });
});
