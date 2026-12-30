import { mkdirSync, writeFileSync } from "node:fs";

mkdirSync("dist", { recursive: true });
const basePath = process.env.PAGES_BASE_PATH ?? "/";
writeFileSync(
  "dist/index.html",
  `<!doctype html><html><body><h1>Built with npm</h1><p data-base="${basePath}">${basePath}</p></body></html>\n`,
  "utf8",
);
