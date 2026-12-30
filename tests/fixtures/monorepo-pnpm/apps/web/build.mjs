import { mkdirSync, writeFileSync } from "node:fs";

mkdirSync("dist", { recursive: true });
const basePath = process.env.PAGES_BASE_PATH ?? "";
const siteType = process.env.PAGES_SITE_TYPE ?? "";
writeFileSync(
  "dist/index.html",
  `<!doctype html><html><body><h1>Monorepo web</h1><span>${siteType}:${basePath}</span></body></html>\n`,
  "utf8",
);
