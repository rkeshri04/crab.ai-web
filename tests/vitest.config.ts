import path from "node:path";
import { defineConfig } from "vitest/config";

const root = path.resolve(import.meta.dirname, "..");

/** Unit tests (`pnpm test`): pure logic only. Browser flows live in tests/e2e (Playwright). */
export default defineConfig({
  root,
  resolve: { alias: { "@": path.join(root, "src") } },
  test: {
    include: ["tests/unit/**/*.test.{ts,mjs}"],
    environment: "node",
    // It imports "next/link", which Node can't resolve by itself.
    server: { deps: { inline: ["@nextshell/web"] } },
  },
});
