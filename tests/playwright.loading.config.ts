import { defineConfig, devices } from "@playwright/test";
import base from "./playwright.config";

/**
 * The loading screens, against a production build: only there does Next.js
 * preload a page's loading screen, so only there can it be seen while the
 * test holds back the page itself. Everything else is as in playwright.config.ts.
 *
 *   pnpm e2e:loading
 */
const [app, aiStub] = base.webServer as Exclude<typeof base.webServer, undefined | { command: string }>;
const port = new URL(app.url!).port;
const setup = base.projects!.find((project) => project.name === "setup")!;

export default defineConfig({
  ...base,
  // Not mixed up with the results of the main run.
  outputDir: "./.output/loading-results",
  reporter: [["list"]],
  projects: [
    setup,
    {
      name: "loading-desktop",
      dependencies: ["setup"],
      testMatch: /loading\.prod\.ts/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
    {
      name: "loading-mobile",
      dependencies: ["setup"],
      testMatch: /loading\.prod\.ts/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 } },
    },
  ],
  webServer: [{ ...app, command: `pnpm exec next build && pnpm exec next start --port ${port}`, timeout: 300_000 }, aiStub],
});
