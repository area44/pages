import { defineConfig } from "rolldown";
import { resolve } from "node:path";

export default defineConfig({
  input: "src/index.ts",
  platform: "node",
  resolve: {
    alias: {
      "@": resolve("."),
    },
  },
  output: {
    file: "dist/index.js",
    format: "esm",
    codeSplitting: false,
    banner: "/* Copyright (c) 2026-present AREA44. All rights reserved. */",
  },
});
