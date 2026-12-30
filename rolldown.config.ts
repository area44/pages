import { defineConfig } from "rolldown";

export default defineConfig({
  input: "src/index.ts",
  platform: "node",
  output: {
    file: "dist/index.js",
    format: "esm",
    codeSplitting: false,
    banner: "/* Copyright (c) 2026-present AREA44. All rights reserved. */",
  },
});
