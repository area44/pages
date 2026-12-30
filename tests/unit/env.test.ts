import { describe, expect, it } from "vitest";
import { readPagesEnv, buildPagesEnv } from "../../src/core/env.js";
import { PagesError } from "../../src/core/errors.js";

function expectPagesError(code: string, fn: () => void): void {
  try {
    fn();
    throw new Error("expected to throw");
  } catch (error) {
    expect(error).toBeInstanceOf(PagesError);
    expect((error as PagesError).code).toBe(code);
  }
}

describe("readPagesEnv", () => {
  it("returns null values when PAGES_BASE and PAGES_URL are unset", () => {
    const env = readPagesEnv({});
    expect(env.base).toBeNull();
    expect(env.url).toBeNull();
  });

  it("reads valid PAGES_BASE and PAGES_URL", () => {
    const env = readPagesEnv({
      PAGES_BASE: "/my-repo/",
      PAGES_URL: "https://owner.github.io",
    });
    expect(env.base).toBe("/my-repo/");
    expect(env.url).toBe("https://owner.github.io");
  });

  it("normalizes PAGES_BASE to trailing slash form", () => {
    const env = readPagesEnv({ PAGES_BASE: "/my-repo" });
    expect(env.base).toBe("/my-repo/");
  });

  it("treats root PAGES_BASE as /", () => {
    const env = readPagesEnv({ PAGES_BASE: "/" });
    expect(env.base).toBe("/");
  });

  it("treats empty PAGES_BASE as unset", () => {
    const env = readPagesEnv({ PAGES_BASE: "", PAGES_URL: "" });
    expect(env.base).toBeNull();
    expect(env.url).toBeNull();
  });

  it("rejects invalid PAGES_BASE values", () => {
    expectPagesError("INVALID_PAGES_BASE", () => readPagesEnv({ PAGES_BASE: "/../secret" }));
    expectPagesError("INVALID_PAGES_BASE", () =>
      readPagesEnv({ PAGES_BASE: "https://example.com/" }),
    );
    expectPagesError("INVALID_PAGES_BASE", () => readPagesEnv({ PAGES_BASE: "/foo\\bar" }));
  });

  it("rejects invalid PAGES_URL values", () => {
    expectPagesError("INVALID_PAGES_URL", () => readPagesEnv({ PAGES_URL: "not-a-url" }));
    expectPagesError("INVALID_PAGES_URL", () => readPagesEnv({ PAGES_URL: "ftp://example.com" }));
  });
});

describe("buildPagesEnv", () => {
  it("builds empty record when both values are null", () => {
    expect(buildPagesEnv({ base: null, url: null })).toEqual({});
  });

  it("builds PAGES_BASE and PAGES_URL when both are set", () => {
    expect(buildPagesEnv({ base: "/repo/", url: "https://owner.github.io" })).toEqual({
      PAGES_BASE: "/repo/",
      PAGES_URL: "https://owner.github.io",
    });
  });

  it("builds only PAGES_BASE when URL is null", () => {
    expect(buildPagesEnv({ base: "/", url: null })).toEqual({ PAGES_BASE: "/" });
  });
});
