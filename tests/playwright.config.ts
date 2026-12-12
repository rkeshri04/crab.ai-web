import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { AI_STUB_PORT, AI_STUB_SECRET, resolveSupabase } from "./e2e/support/env";

/**
 * End-to-end and visual regression tests.
 *
 *   supabase start            # local Supabase (Docker), OR put a dev project's keys in
 *                             # .env.e2e.local (E2E_ALLOW_REMOTE=1, see tests/e2e/support/env.ts)
 *   pnpm e2e                  # run everything
 *   pnpm e2e:baseline         # re-capture tests/e2e/__baseline__ screenshots after a UI change
 *
 * The app gets its own dev server on PORT, wired to the test Supabase and a
 * local AI stub, and never reuses an already-running server (that one may point
 * at production).
 */
const PORT = 5179;
const ROOT = path.resolve(import.meta.dirname, "..");
const OUTPUT = path.join(import.meta.dirname, ".output");
const sb = resolveSupabase();

export default defineConfig({
  testDir: "./e2e",
  snapshotPathTemplate: "{testDir}/__baseline__/{projectName}/{arg}{ext}",
  globalSetup: "./e2e/global-setup.ts",
  outputDir: path.join(OUTPUT, "results"),
  fullyParallel: true,
  workers: process.env.CI ? 2 : 2,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never", outputFolder: path.join(OUTPUT, "report") }]],
  timeout: 45_000,
  expect: {
    timeout: 10_000,
    toHaveScreenshot: { maxDiffPixelRatio: 0.001, animations: "disabled", caret: "hide" },
  },
  use: {
    baseURL: `http://localhost:${PORT}`,
    timezoneId: "America/New_York",
    locale: "en-US",
    colorScheme: "light",
    trace: "retain-on-failure",
    launchOptions: {
      args: ["--disable-dev-shm-usage", "--disable-gpu"],
    },
  },
  projects: [
    // Signs each test user in once and saves the session (see e2e/auth.setup.ts).
    {
      name: "setup",
      testMatch: /auth\.setup\.ts/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
    {
      name: "desktop",
      dependencies: ["setup"],
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
    {
      // Screenshots only; behavior specs run once, on desktop.
      name: "mobile",
      dependencies: ["setup"],
      testMatch: /(visual|design)\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 } },
    },
  ],
  webServer: [
    {
      command: `pnpm exec next dev --port ${PORT}`,
      cwd: ROOT,
      env: {
        NEXT_DIST_DIR: ".next-e2e",
        NEXT_PUBLIC_SUPABASE_URL: sb.url,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: sb.publishableKey,
        // The server calls a local AI stub instead of the Cloudflare worker.
        CRAB_AI_WORKER_URL: `http://127.0.0.1:${AI_STUB_PORT}`,
        CRAB_AI_WORKER_SECRET: AI_STUB_SECRET,
        // A few short lectures stand in for a library too long for one question, so the chat has to choose.
        CRAB_CHAT_BUDGET: "14000",
      },
      url: `http://localhost:${PORT}`,
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: `node tests/e2e/support/ai-stub.mjs ${AI_STUB_PORT}`,
      cwd: ROOT,
      env: { E2E_AI_STUB_SECRET: AI_STUB_SECRET },
      url: `http://127.0.0.1:${AI_STUB_PORT}/__stub/health`,
      reuseExistingServer: false,
    },
  ],
});
