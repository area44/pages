import { appendFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { PagesError } from "@/src/core/errors.js";

function formatOutputEntry(name: string, value: string): string {
  if (!value.includes("\n") && !value.includes("\r")) {
    return `${name}=${value}\n`;
  }
  let delimiter = `EOF_${randomBytes(12).toString("hex")}`;
  while (value.includes(delimiter)) {
    delimiter = `EOF_${randomBytes(12).toString("hex")}`;
  }
  return `${name}<<${delimiter}\n${value}\n${delimiter}\n`;
}

export function setOutputs(
  outputs: Record<string, string>,
  env: NodeJS.ProcessEnv = process.env,
): void {
  const outputFile = env.GITHUB_OUTPUT;
  if (!outputFile) {
    return;
  }

  let content = "";
  for (const [name, value] of Object.entries(outputs)) {
    if (!/^[a-zA-Z0-9_-]+$/.test(name)) {
      throw new PagesError({
        code: "INVALID_OUTPUT_NAME",
        stage: "outputs",
        message: `Output name "${name}" contains invalid characters.`,
      });
    }
    content += formatOutputEntry(name, value);
  }

  appendFileSync(outputFile, content, "utf8");
}

export function exportEnv(
  vars: Record<string, string>,
  env: NodeJS.ProcessEnv = process.env,
): void {
  const envFile = env.GITHUB_ENV;
  if (!envFile) {
    return;
  }

  let content = "";
  for (const [name, value] of Object.entries(vars)) {
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) {
      throw new PagesError({
        code: "INVALID_ENV_NAME",
        stage: "outputs",
        message: `Environment variable name "${name}" is invalid.`,
      });
    }
    content += formatOutputEntry(name, value);
  }

  appendFileSync(envFile, content, "utf8");
}
