import path from "node:path";
import { defineConfig } from "vitest/config";

const root = path.resolve(import.meta.dirname, "../..");

/** `pnpm eval:times`: whether the times the real model cites are where the answer was said. */
export default defineConfig({
  root,
  resolve: { alias: { "@": path.join(root, "src") } },
  test: {
    include: ["tests/times-eval/**/*.eval.ts"],
    environment: "node",
  },
});
