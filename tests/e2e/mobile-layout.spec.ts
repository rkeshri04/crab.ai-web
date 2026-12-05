import { expect, test, type Locator } from "@playwright/test";
import { login, openFolder } from "./support/app";
import { deepFolderName, ids } from "./support/data";
import { startRecording } from "./support/recording";

/** On a phone the page gets the full width, and the sidebar opens from a menu. */
test.use({ viewport: { width: 390, height: 844 } });

test("the menu opens, navigates and closes", async ({ page }) => {
  await login(page, "alice");
  await expect(page.getByRole("complementary")).toHaveCount(0);
  const main = await page.getByRole("main").boundingBox();
  expect(main!.width).toBe(390);

  const open = page.getByRole("button", { name: "Open menu" });
  const menu = page.getByRole("dialog", { name: "Menu" });
  await open.click();
  await menu.getByRole("button", { name: "Intro to Biology" }).click();
  await expect(menu).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Intro to Biology" })).toBeVisible();

  await open.click();
  await menu.getByRole("button", { name: "Close menu" }).click();
  await expect(menu).toHaveCount(0);
});

test("the menu closes when the window becomes wide", async ({ page }) => {
  await login(page, "alice");
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.setViewportSize({ width: 1200, height: 800 });
  await expect(page.getByRole("dialog", { name: "Menu" })).toHaveCount(0);
  await expect(page.getByRole("complementary")).toBeVisible();
});

test("the dashboard and a recording fit the screen", async ({ page }) => {
  await login(page, "alice");
  await expect(page.getByRole("button", { name: "New Recording" })).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  await page.getByRole("main").getByText("Intro to Biology").click();
  // The two rows that are the widest on this page.
  for (const text of [page.getByText("Duration:"), page.getByRole("button", { name: "Clean Text" })]) {
    await text.scrollIntoViewIfNeeded();
    await expect(text).toBeInViewport({ ratio: 1 });
  }
});

test("a deeply nested folder fits the screen, and the menu leads to it", async ({ page }) => {
  await login(page, "dana");
  await page.goto(`/f/${ids.dana.chain[9]}`);
  const main = page.getByRole("main");
  const crumbs = main.getByRole("navigation", { name: "Breadcrumb" });
  await expect(crumbs.getByRole("link", { name: deepFolderName(9) })).toBeVisible();
  const width = () => page.evaluate(() => document.documentElement.scrollWidth);
  expect(await width()).toBe(390);
  await crumbs.getByRole("button", { name: "Show the full path" }).click();
  await expect(crumbs.getByRole("link", { name: deepFolderName(2) })).toBeVisible();
  expect(await width()).toBe(390);

  // The folders leading to the open one are expanded.
  await page.getByRole("button", { name: "Open menu" }).click();
  const menu = page.getByRole("dialog", { name: "Menu" });
  await expect(menu.getByRole("button", { name: deepFolderName(10), exact: true })).toHaveAttribute("aria-current", "page");
  await menu.getByRole("button", { name: deepFolderName(8), exact: true }).click();
  await expect(menu).toHaveCount(0);
  await expect(page).toHaveURL(`/f/${ids.dana.chain[7]}`);
});

test("the live recording screen fits, even with a long title", async ({ page }) => {
  await login(page, "uma");
  await startRecording(page, "Organic chemistry, reaction mechanisms and a very long title");
  for (const control of [page.getByRole("button", { name: "Stop & Save" }), page.getByRole("combobox", { name: "Spoken language" })]) {
    await expect(control).toBeInViewport({ ratio: 1 });
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("choosing among deeply nested folders fits the screen", async ({ page }) => {
  await login(page, "dana");
  await page.goto(`/f/${ids.dana.chain[9]}`);
  await page.getByRole("button", { name: "New Recording" }).click();
  const saveTo = page.getByRole("combobox", { name: "Save to" });
  await expect(saveTo).toBeInViewport({ ratio: 1 });
  // The folder's own name is what stays readable.
  await expect(saveTo.getByText(deepFolderName(10))).toBeInViewport();
  await saveTo.click();
  const list = await page.getByRole("listbox").boundingBox();
  expect(list!.x).toBeGreaterThanOrEqual(0);
  expect(list!.x + list!.width).toBeLessThanOrEqual(390);
});

/** The dialog spans the screen and sits on its bottom edge, once it has slid in. */
async function expectBottomSheet(dialog: Locator) {
  await expect
    .poll(async () => {
      const box = await dialog.boundingBox();
      return box && { x: Math.round(box.x), width: Math.round(box.width), bottom: Math.round(box.y + box.height) };
    })
    .toEqual({ x: 0, width: 390, bottom: 844 });
}

test("dialogs are bottom sheets", async ({ page }) => {
  await login(page, "uma");

  await page.getByRole("button", { name: "New Folder" }).click();
  await expectBottomSheet(page.getByRole("dialog", { name: "Create new folder" }));
  await page.keyboard.press("Escape");

  await openFolder(page, "Reliability");
  await page.getByRole("button", { name: "New Recording" }).click();
  await expectBottomSheet(page.getByRole("dialog", { name: "New Recording" }));
  await page.keyboard.press("Escape");

  await startRecording(page, "Sheets");
  await page.getByRole("button", { name: "Stop & Save" }).click();
  const stop = page.getByRole("dialog", { name: "Stop recording?" });
  await expectBottomSheet(stop);
  await stop.getByRole("button", { name: "Continue recording" }).click();

  await page.goBack();
  const leave = page.getByRole("dialog", { name: "Leave this recording?" });
  await expectBottomSheet(leave);
  // Tapping above the sheet dismisses it.
  await page.mouse.click(195, 40);
  await expect(leave).toHaveCount(0);
});
