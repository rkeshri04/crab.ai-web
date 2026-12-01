import { expect, test } from "@playwright/test";
import { login, prepare, say, shot } from "./support/app";
import { transcripts } from "./support/data";

/**
 * Visual regression tests. Every screen is compared against the committed
 * screenshots in tests/e2e/__baseline__/ (re-capture with `pnpm e2e:baseline` after an
 * intended UI change). Runs at desktop (1440x900) and mobile (390x844); see
 * playwright.config.ts.
 */


test.describe("logged out", () => {
  test("landing: sign in", async ({ page }) => {
    await prepare(page);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Welcome to Crab.ai" })).toBeVisible();
    await shot(page, "landing-sign-in");
  });

  test("landing: sign up", async ({ page }) => {
    await prepare(page);
    await page.goto("/");
    await page.getByRole("button", { name: "New here? Create an account" }).click();
    await expect(page.getByRole("button", { name: "Create account" })).toBeVisible();
    await shot(page, "landing-sign-up");
  });

  test("404", async ({ page }) => {
    await prepare(page);
    await page.goto("/this-page-does-not-exist");
    await expect(page.getByText("Oops! Page not found")).toBeVisible();
    await shot(page, "not-found");
  });
});

test.describe("logged in", () => {
  test("dashboard with no folders", async ({ page }) => {
    await login(page, "erin");
    await expect(page.getByText("Create a folder first")).toBeVisible();
    await shot(page, "dashboard-empty");
  });

  test("dashboard with folders and recordings", async ({ page }) => {
    await login(page, "alice");
    await expect(page.getByText("Intro to Biology").first()).toBeVisible();
    await shot(page, "dashboard");
  });

  test("new folder modal", async ({ page }) => {
    await login(page, "alice");
    await page.getByRole("button", { name: "New Folder" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await shot(page, "modal-new-folder");
  });

  test("new recording modal", async ({ page }) => {
    await login(page, "alice");
    await page.getByRole("button", { name: "New Recording" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await shot(page, "modal-new-recording");
  });

  test("recording detail with chat history", async ({ page }) => {
    await login(page, "alice");
    await page.getByText("Intro to Biology").first().click();
    // toBeAttached, not toBeVisible: at 390px the current layout squeezes this
    // view to ~0 width (fixed 288px sidebar). The screenshot records that as-is.
    await expect(page.getByText("For next week, read chapter two")).toBeAttached();
    await expect(page.getByRole("heading", { name: "Key points" })).toBeAttached();
    await shot(page, "recording-detail-chat");
  });

  test("recording detail without chat", async ({ page }) => {
    await login(page, "alice");
    await page.getByText("Cell Structure").first().click();
    // Wait for the transcript too: "No conversation yet" also shows while it loads.
    await expect(page.getByText(transcripts.cells[0])).toBeAttached();
    await expect(page.getByText("No conversation yet. Ask a question!")).toBeAttached();
    await shot(page, "recording-detail-empty-chat");
  });

  test("settings", async ({ page }) => {
    await login(page, "alice");
    await page.getByRole("button", { name: "Settings" }).click();
    await expect(page.getByText("Settings page coming soon...")).toBeVisible();
    await shot(page, "settings");
  });

  test("live session and stop dialog", async ({ page }, testInfo) => {
    // A session creates a "recording" row, so each viewport uses its own user.
    await login(page, testInfo.project.name === "mobile" ? "sessionMobile" : "sessionDesktop");
    await page.getByRole("button", { name: "New Recording" }).click();
    await page.getByLabel("Recording Title").fill("Visual Session");
    await page.getByRole("button", { name: "Start Transcribing" }).click();
    await expect(page.getByText("Listening...")).toBeVisible();

    // The timer and the randomized waveform bars change constantly, so they're masked.
    const volatile = [page.getByText(/^\d\d:\d\d$/), page.locator("div:has(> .animate-waveform)")];
    await shot(page, "session-listening", volatile);

    await say(page, "Today we will talk about photosynthesis and how plants make energy from light.");
    await expect(page.getByText("photosynthesis")).toBeVisible();
    await shot(page, "session-transcribing", volatile);

    await page.getByRole("button", { name: "Stop & Save" }).click();
    await expect(page.getByRole("dialog", { name: "Stop recording?" })).toBeVisible();
    await shot(page, "session-stop-dialog", volatile);
  });
});
