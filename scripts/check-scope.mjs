import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();

const forbiddenPatterns = [
  { name: "actions/upload-pages-artifact", regex: /actions\/upload-pages-artifact/ },
  { name: "actions/deploy-pages", regex: /actions\/deploy-pages/ },
  { name: "pages: write permission", regex: /pages:\s*write/ },
  { name: "id-token: write permission", regex: /id-token:\s*write/ },
  { name: "page_url output", regex: /\bpage_url\b/ },
  { name: "deployment-id output", regex: /\bdeployment[-_]id\b/i },
  { name: "artifact-id output", regex: /\bartifact[-_]id\b/i },
];

const sourceForbiddenPatterns = [
  { name: "eval()", regex: /\beval\s*\(/ },
  { name: "new Function()", regex: /\bnew\s+Function\s*\(/ },
];

const shaPinRegex = /^\s*-?\s*uses:\s*(?!\.\/)([^\s#]+)\s*(?:#.*)?$/;
const pinnedActionRegex = /^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)*@[0-9a-f]{40}$/;

function walkFiles(dir) {
  if (!existsSync(dir)) return [];
  const results = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      results.push(...walkFiles(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

const errors = [];

const filesToScan = [
  ...(existsSync(join(root, "action.yml")) ? [join(root, "action.yml")] : []),
  ...walkFiles(join(root, "src")),
  ...walkFiles(join(root, ".github", "workflows")),
];

for (const file of filesToScan) {
  const rel = relative(root, file);
  const content = readFileSync(file, "utf8");

  for (const pattern of forbiddenPatterns) {
    if (pattern.regex.test(content)) {
      errors.push(`${rel}: forbidden deployment reference found (${pattern.name})`);
    }
  }

  if (rel.startsWith("src/")) {
    for (const pattern of sourceForbiddenPatterns) {
      if (pattern.regex.test(content)) {
        errors.push(`${rel}: forbidden dynamic code execution found (${pattern.name})`);
      }
    }
  }

  if (rel === "action.yml" || rel.startsWith(".github/workflows/")) {
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const match = shaPinRegex.exec(lines[i]);
      if (match) {
        const ref = match[1].replace(/^['"]|['"]$/g, "");
        if (!pinnedActionRegex.test(ref)) {
          errors.push(
            `${rel}:${i + 1}: action "${ref}" must be pinned to a full 40-char commit SHA`,
          );
        }
      }
    }
  }
}

if (errors.length > 0) {
  console.error("Scope/security check failed:");
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log(`Scope/security check passed (${filesToScan.length} files scanned).`);
