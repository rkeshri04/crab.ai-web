import { expect, test } from "@playwright/test";
import { prepare, shot } from "./support/app";

/**
 * The design system page (/design-system, dev only) against its screenshot
 * baseline: catches drift in tokens, fonts and UI components.
 */
test("design system page", async ({ page }) => {
  await prepare(page);
  await page.goto("/design-system");
  await expect(page.getByRole("heading", { name: "Design system" })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await shot(page, "design-system");
});

test("design system dialog", async ({ page }) => {
  await prepare(page);
  await page.goto("/design-system");
  await page.getByRole("button", { name: "Open dialog" }).click();
  await expect(page.getByRole("dialog", { name: "Stop recording?" })).toBeVisible();
  await shot(page, "design-system-dialog");
});
