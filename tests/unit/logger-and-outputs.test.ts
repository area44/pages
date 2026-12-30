import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { redactSecrets } from "../../src/core/logger.js";
import { exportEnv, setOutputs } from "../../src/core/outputs.js";
import { PagesError } from "../../src/core/errors.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "area44-pages-logger-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("redactSecrets", () => {
  it("redacts token values from secret-named env variables", () => {
    const fakeSecret = "super_secret_env_value_123456";
    const env = { MY_API_TOKEN: fakeSecret, PUBLIC_FLAG: "visible_value_123" };
    const result = redactSecrets(`Token is ${fakeSecret} and flag is visible_value_123`, env);
    expect(result).not.toContain(fakeSecret);
    expect(result).toContain("***");
    expect(result).toContain("visible_value_123");
  });

  it("redacts common token formats and URL basic auth", () => {
    const ghp = `ghp_${"a1B2c3D4e5F6g7H8i9J0k1L2m3"}`;
    const pat = `github_pat_${"A1B2C3D4E5F6G7H8I9J0_12345"}`;
    const npmTok = `npm_${"z9Y8x7W6v5U4t3S2r1Q0p9O8"}`;
    const input = `${ghp} ${pat} ${npmTok} Bearer abcdefghijklmnop https://user:pass123@registry.example.com/pkg`;
    const result = redactSecrets(input, {});
    expect(result).not.toContain(ghp);
    expect(result).not.toContain(pat);
    expect(result).not.toContain(npmTok);
    expect(result).not.toContain("abcdefghijklmnop");
    expect(result).not.toContain("pass123");
    expect(result).toContain("https://***:***@registry.example.com/pkg");
  });
});

describe("setOutputs and exportEnv", () => {
  it("writes single-line and multiline outputs safely with random delimiters", () => {
    const dir = makeTempDir();
    const outFile = join(dir, "github_output");
    writeFileSync(outFile, "", "utf8");

    setOutputs(
      {
        "output-dir": "dist",
        "multiline-value": "line1\nline2",
      },
      { GITHUB_OUTPUT: outFile },
    );

    const content = readFileSync(outFile, "utf8");
    expect(content).toContain("output-dir=dist\n");
    expect(content).toMatch(/multiline-value<<EOF_[0-9a-f]{24}\nline1\nline2\nEOF_[0-9a-f]{24}\n/);
  });

  it("rejects invalid output and env variable names", () => {
    const dir = makeTempDir();
    const outFile = join(dir, "out");
    writeFileSync(outFile, "", "utf8");

    expect(() => setOutputs({ "bad name": "x" }, { GITHUB_OUTPUT: outFile })).toThrowError(
      PagesError,
    );
    expect(() => exportEnv({ "bad-name": "x" }, { GITHUB_ENV: outFile })).toThrowError(PagesError);
  });
});
