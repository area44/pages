const SECRET_ENV_NAME_PATTERN =
  /(TOKEN|SECRET|PASSWORD|PASSWD|API_KEY|AUTH|PRIVATE_KEY|CREDENTIAL)/i;

const TOKEN_VALUE_PATTERNS: RegExp[] = [
  /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\bnpm_[A-Za-z0-9]{20,}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi,
  /(https?:\/\/)([^:@/\s]+):([^@/\s]+)@/gi,
  /((?:token|secret|password|apikey|api_key|auth)[=:]\s*)([^\s&'"]{6,})/gi,
];

export function collectSecretValues(env: NodeJS.ProcessEnv = process.env): string[] {
  const values: string[] = [];
  for (const [key, value] of Object.entries(env)) {
    if (!value || value.length < 8) {
      continue;
    }
    if (SECRET_ENV_NAME_PATTERN.test(key)) {
      values.push(value);
    }
  }
  // Longer secrets first so substrings do not leave trailing fragments.
  return [...new Set(values)].toSorted((a, b) => b.length - a.length);
}

export function redactSecrets(input: string, env: NodeJS.ProcessEnv = process.env): string {
  let output = input;

  for (const secret of collectSecretValues(env)) {
    if (output.includes(secret)) {
      output = output.split(secret).join("***");
    }
  }

  output = output
    .replace(TOKEN_VALUE_PATTERNS[0]!, "***")
    .replace(TOKEN_VALUE_PATTERNS[1]!, "***")
    .replace(TOKEN_VALUE_PATTERNS[2]!, "***")
    .replace(TOKEN_VALUE_PATTERNS[3]!, "Bearer ***")
    .replace(TOKEN_VALUE_PATTERNS[4]!, "$1***:***@")
    .replace(TOKEN_VALUE_PATTERNS[5]!, "$1***");

  return output;
}

export interface Logger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
  group(title: string): void;
  endGroup(): void;
  debug(message: string): void;
}

function escapeAnnotation(value: string): string {
  return value.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
}

export function createLogger(env: NodeJS.ProcessEnv = process.env): Logger {
  const isActions = env.GITHUB_ACTIONS === "true";
  const debugEnabled = env.RUNNER_DEBUG === "1" || env.ACTIONS_STEP_DEBUG === "true";

  const sanitize = (msg: string): string => redactSecrets(msg, env);

  return {
    info(message: string): void {
      process.stdout.write(`${sanitize(message)}\n`);
    },
    warn(message: string): void {
      const clean = sanitize(message);
      if (isActions) {
        process.stdout.write(`::warning::${escapeAnnotation(clean)}\n`);
      } else {
        process.stderr.write(`WARNING: ${clean}\n`);
      }
    },
    error(message: string): void {
      const clean = sanitize(message);
      if (isActions) {
        process.stdout.write(`::error::${escapeAnnotation(clean)}\n`);
      } else {
        process.stderr.write(`ERROR: ${clean}\n`);
      }
    },
    group(title: string): void {
      const clean = sanitize(title);
      if (isActions) {
        process.stdout.write(`::group::${clean}\n`);
      } else {
        process.stdout.write(`\n--- ${clean} ---\n`);
      }
    },
    endGroup(): void {
      if (isActions) {
        process.stdout.write("::endgroup::\n");
      }
    },
    debug(message: string): void {
      if (!debugEnabled) {
        return;
      }
      const clean = sanitize(message);
      if (isActions) {
        process.stdout.write(`::debug::${escapeAnnotation(clean)}\n`);
      } else {
        process.stdout.write(`DEBUG: ${clean}\n`);
      }
    },
  };
}
