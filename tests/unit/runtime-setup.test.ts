import { describe, expect, it } from "vitest";
import { resolveRuntimeSetupPlan } from "@/src/setup/runtime.js";

describe("resolveRuntimeSetupPlan", () => {
  it("does not setup Node for Bun runtime with no package manager", () => {
    const plan = resolveRuntimeSetupPlan(
      { runtime: "bun", version: "1.2.3", source: "explicit", configFile: null },
      null,
    );
    expect(plan).toEqual({
      setupNode: false,
      nodeVersion: "1.2.3",
      setupBun: true,
      bunVersion: "1.2.3",
    });
  });

  it("does not setup Node for Bun runtime with Bun package manager", () => {
    const plan = resolveRuntimeSetupPlan(
      { runtime: "bun", version: null, source: "devEngines", configFile: "package.json" },
      "bun",
    );
    expect(plan.setupNode).toBe(false);
    expect(plan.setupBun).toBe(true);
  });

  it("sets up Node for Bun runtime when npm is the package manager", () => {
    const plan = resolveRuntimeSetupPlan(
      { runtime: "bun", version: null, source: "explicit", configFile: null },
      "npm",
    );
    expect(plan.setupNode).toBe(true);
    expect(plan.setupBun).toBe(true);
  });

  it("sets up Node for Node runtime", () => {
    const plan = resolveRuntimeSetupPlan(
      { runtime: "node", version: "26", source: "nvmrc", configFile: ".nvmrc" },
      "pnpm",
    );
    expect(plan.setupNode).toBe(true);
    expect(plan.setupBun).toBe(false);
  });
});
