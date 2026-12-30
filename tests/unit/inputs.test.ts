import { describe, expect, it } from "vitest";
import { parseInputs, parsePhase } from "../../src/core/inputs.js";
import { PagesError } from "../../src/core/errors.js";

describe("parseInputs", () => {
  it("returns documented defaults when env vars are unset", () => {
    const inputs = parseInputs({});
    expect(inputs).toEqual({
      nodeVersion: null,
      runtime: "auto",
      packageManager: "auto",
      installCommand: "auto",
      buildCommand: "auto",
      outputDir: "auto",
      workingDirectory: ".",
      cache: true,
    });
  });

  it("parses valid explicit inputs", () => {
    const inputs = parseInputs({
      INPUT_NODE_VERSION: "22.12.0",
      INPUT_RUNTIME: "node",
      INPUT_PACKAGE_MANAGER: "PNPM",
      INPUT_INSTALL_COMMAND: "pnpm install",
      INPUT_BUILD_COMMAND: "pnpm run build:docs",
      INPUT_OUTPUT_DIR: "docs-dist",
      INPUT_WORKING_DIRECTORY: "apps/web",
      INPUT_CACHE: "false",
    });
    expect(inputs).toEqual({
      nodeVersion: "22.12.0",
      runtime: "node",
      packageManager: "pnpm",
      installCommand: "pnpm install",
      buildCommand: "pnpm run build:docs",
      outputDir: "docs-dist",
      workingDirectory: "apps/web",
      cache: false,
    });
  });

  it("rejects invalid package-manager", () => {
    expect(() => parseInputs({ INPUT_PACKAGE_MANAGER: "pip" })).toThrowError(PagesError);
  });

  it("rejects invalid runtime", () => {
    expect(() => parseInputs({ INPUT_RUNTIME: "deno" })).toThrowError(PagesError);
  });

  it("rejects invalid cache boolean", () => {
    expect(() => parseInputs({ INPUT_CACHE: "yes" })).toThrowError(/INVALID_CACHE|Invalid cache/);
  });

  it("rejects control characters and null bytes", () => {
    expect(() => parseInputs({ INPUT_OUTPUT_DIR: "dist\nrm -rf /" })).toThrowError(PagesError);
    expect(() => parseInputs({ INPUT_BUILD_COMMAND: "build\0evil" })).toThrowError(PagesError);
  });
});

describe("parsePhase", () => {
  it("defaults to build", () => {
    expect(parsePhase({})).toBe("build");
    expect(parsePhase({ ACTION_PHASE: "" })).toBe("build");
  });

  it("accepts documented phases", () => {
    expect(parsePhase({ ACTION_PHASE: "detect" })).toBe("detect");
    expect(parsePhase({ ACTION_PHASE: "build" })).toBe("build");
  });

  it("rejects unknown phases", () => {
    expect(() => parsePhase({ ACTION_PHASE: "cache-path" })).toThrowError(PagesError);
    expect(() => parsePhase({ ACTION_PHASE: "prepare" })).toThrowError(PagesError);
    expect(() => parsePhase({ ACTION_PHASE: "deploy" })).toThrowError(PagesError);
  });
});
