import path from "node:path";
import { defineConfig } from "vitest/config";

const root = path.resolve(import.meta.dirname, "../..");

/** `pnpm eval:catch-up`: how fast and how good "Catch me up" is with the real model. */
export default defineConfig({
  root,
  resolve: { alias: { "@": path.join(root, "src") } },
  test: {
    include: ["tests/catch-up-eval/**/*.eval.ts"],
    environment: "node",
  },
});
