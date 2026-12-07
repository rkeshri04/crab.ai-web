import path from "node:path";
import { defineConfig } from "vitest/config";

const root = path.resolve(import.meta.dirname, "../..");

/** `pnpm eval:planner`: runs the Planner scan on real transcripts against the real model. */
export default defineConfig({
  root,
  resolve: { alias: { "@": path.join(root, "src") } },
  test: {
    include: ["tests/planner-eval/**/*.eval.ts"],
    environment: "node",
  },
});
