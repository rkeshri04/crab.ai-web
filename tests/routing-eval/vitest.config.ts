import path from "node:path";
import { defineConfig } from "vitest/config";

const root = path.resolve(import.meta.dirname, "../..");

/** `pnpm eval:routing`: whether what a chat question sends holds its answer, over a library of real lectures. */
export default defineConfig({
  root,
  resolve: { alias: { "@": path.join(root, "src") } },
  test: {
    include: ["tests/routing-eval/**/*.eval.ts"],
    environment: "node",
  },
});
