import { mkdirSync, writeFileSync } from "node:fs";
mkdirSync("dist", { recursive: true });
writeFileSync("dist/index.html", "<!doctype html><html><body><h1>Node runtime bun pm</h1></body></html>\n", "utf8");
