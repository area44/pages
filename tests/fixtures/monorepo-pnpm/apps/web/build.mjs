import { mkdirSync, writeFileSync } from "node:fs";

mkdirSync("dist", { recursive: true });
const basePath = process.env.PAGES_BASE ?? "";
writeFileSync(
  "dist/index.html",
  `<!doctype html><html><body><h1>Monorepo web</h1><span data-base="${basePath}">${basePath}</span></body></html>\n`,
  "utf8",
);
