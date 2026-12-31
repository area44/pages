import type { Stage } from "@/src/types/index.js";

export interface PagesErrorOptions {
  code: string;
  stage: Stage;
  message: string;
  remediation?: string;
  cause?: unknown;
}

export class PagesError extends Error {
  readonly code: string;
  readonly stage: Stage;
  readonly remediation: string | undefined;

  constructor(options: PagesErrorOptions) {
    super(options.message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "PagesError";
    this.code = options.code;
    this.stage = options.stage;
    this.remediation = options.remediation;
  }

  format(): string {
    const lines = [`[${this.stage}] ${this.code}: ${this.message}`];
    if (this.remediation) {
      lines.push(`Remediation: ${this.remediation}`);
    }
    return lines.join("\n");
  }
}

export function isPagesError(value: unknown): value is PagesError {
  return value instanceof PagesError;
}
