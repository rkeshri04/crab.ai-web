import { expect, test, type Page } from "@playwright/test";
import { accountButton, chooseFromAccountMenu, login } from "./support/app";
import { arrange, heading, main, row, sidebarOf } from "./support/arrange";
import { ids } from "./support/data";
import { openAssistant } from "./support/layout";

/** From 768 px up the sidebar can be resized, and collapsed to a strip of icons. */

const handle = (page: Page) => page.getByRole("separator", { name: "Resize sidebar" });
const collapseButton = (page: Page) => sidebarOf(page).getByRole("button", { name: "Close sidebar" });
const expandButton = (page: Page) => sidebarOf(page).getByRole("button", { name: "Lock sidebar open" });
const sidebarWidth = async (page: Page) => Math.round((await sidebarOf(page).boundingBox())!.width);
/** While the two slide past each other, the strip and the sidebar are both there. */
const settled = (page: Page) => expect(sidebarOf(page)).toHaveCount(1);
async function collapse(page: Page) {
  await collapseButton(page).click();
  await settled(page);
}
async function expand(page: Page) {
  await expandButton(page).click();
  await settled(page);
}
async function shortcut(page: Page) {
  await page.keyboard.press("ControlOrMeta+b");
  await settled(page);
}

/** A folder holding a subfolder and, in that, a recording with a transcript; the names are long. */
async function lectures() {
  const data = await arrange(ids.nina.folder);
  const folder = data.named("A folder with a name much too long to fit in any sidebar");
  const subfolder = data.named("Week");
  const title = data.named("A lecture with a title much too long to fit in any sidebar");
  const folderId = await data.folder(folder);
  const subfolderId = await data.folder(subfolder, folderId);
  const recordingId = await data.recording(title, subfolderId);
  await data.transcript(recordingId, "The lecture goes on.");
  return { folder, subfolder, title, folderId, path: `/r/${recordingId}` };
}

test("collapses and expands by button and shortcut, keeping what was open", async ({ page }) => {
  const { subfolder, title } = await lectures();
  await login(page, "nina");
  const sidebar = sidebarOf(page);
  await sidebar.getByRole("button", { name: `Expand ${subfolder}` }).click();
  await expect(row(sidebar, title)).toBeVisible();

  await collapse(page);
  await expect(expandButton(page)).toBeFocused();
  expect(await sidebarWidth(page)).toBe(56);
  await expect(handle(page)).toHaveCount(0);
  await expect(row(sidebar, title)).toHaveCount(0);
  // Polled: the page slides into the room.
  await expect.poll(async () => (await main(page).boundingBox())!.width).toBe(1440 - 56);

  await page.keyboard.press("Enter");
  await settled(page);
  await expect(collapseButton(page)).toBeFocused();
  expect(await sidebarWidth(page)).toBe(288);
  await expect(row(sidebar, title)).toBeVisible();

  await shortcut(page);
  await expect(expandButton(page)).toBeFocused();
  await shortcut(page);
  await expect(collapseButton(page)).toBeFocused();
  await expect(row(sidebar, title)).toBeVisible();

  // Recordings has no page of its own: its icon opens the sidebar at the section, even a closed one.
  await sidebar.getByRole("button", { name: "Recordings", exact: true }).click();
  await expect(row(sidebar, title)).toHaveCount(0);
  await collapse(page);
  await sidebar.getByRole("button", { name: "Recordings", exact: true }).click();
  await settled(page);
  await expect(row(sidebar, title)).toBeVisible();
});

test("hovering the closed sidebar's button floats it under the button, and a click locks it open", async ({ page }) => {
  await login(page, "alice");
  await collapse(page);
  const pageLeft = async () => (await main(page).boundingBox())!.x;
  await expect.poll(pageLeft).toBe(56);
  const overlaid = page.getByRole("link", { name: "Intro to Biology", exact: true }).and(page.locator("aside a"));

  await expandButton(page).hover();
  await expect(overlaid).toBeVisible();
  expect(await pageLeft()).toBe(56);
  const floating = page.locator("aside", { has: overlaid });
  const button = (await expandButton(page).boundingBox())!;
  expect((await floating.boundingBox())!.y).toBeGreaterThanOrEqual(button.y + button.height);
  // Anywhere over it keeps it out; its menus do too, though they reach past it.
  await overlaid.hover();
  await expect(overlaid).toBeVisible();
  await page.mouse.move(900, 400);
  await expect(overlaid).toBeHidden();

  await expandButton(page).hover();
  await expect(overlaid).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(overlaid).toBeHidden();

  await page.mouse.move(900, 400);
  await expandButton(page).hover();
  await expect(overlaid).toBeVisible();
  await expandButton(page).click();
  await expect(collapseButton(page)).toBeFocused();
  await expect.poll(pageLeft).toBe(288);
});

test("every icon of the strip is named and leads to its page", async ({ page }) => {
  const { folderId, path } = await lectures();
  await login(page, "nina");
  await collapse(page);
  const sidebar = sidebarOf(page);
  const icon = (name: string) => sidebar.getByRole("link", { name, exact: true });
  const recordings = sidebar.getByRole("button", { name: "Recordings", exact: true });
  const marked = sidebar.locator("[aria-current]");

  for (const [name, url] of [
    ["Planner", "/planner"],
    ["Chat", "/chat"],
    ["Trash", "/trash"],
    ["Home", "/"],
  ]) {
    await expect(icon(name)).toHaveAttribute("title", name);
    await icon(name).click();
    await expect(page).toHaveURL(url);
    await expect(icon(name)).toHaveAttribute("aria-current", "page");
    await expect(marked).toHaveCount(1);
  }
  await expect(recordings).toHaveAttribute("title", "Recordings");

  // An open folder or recording is one of the Recordings' pages.
  for (const url of [`/f/${folderId}`, path]) {
    await page.goto(url);
    await expect(recordings).toHaveAttribute("aria-current", "true");
    await expect(marked).toHaveCount(1);
  }

  await expect(accountButton(page)).toHaveAttribute("title", "Nina Starter");
  await chooseFromAccountMenu(page, "Usage");
  await page.keyboard.press("Escape");
  await expect(accountButton(page)).toBeFocused();

  await accountButton(page).click();
  const menu = page.getByRole("menu");
  // Not squeezed to the width of the picture it opens from. Polled: it zooms in.
  await expect.poll(async () => (await menu.boundingBox())!.width).toBeGreaterThanOrEqual(160);
  await menu.getByRole("menuitem", { name: "Settings" }).click();
  await expect(heading(page, "Settings")).toBeVisible();
});

test("is resized by mouse and keyboard, and remembered", async ({ page }) => {
  const { folder, subfolder, title } = await lectures();
  await login(page, "nina");
  await expect(handle(page)).toHaveAttribute("aria-valuenow", "288");
  await expect(handle(page)).toHaveAttribute("aria-valuemin", "220");
  await expect(handle(page)).toHaveAttribute("aria-valuemax", "400");

  const box = (await handle(page).boundingBox())!;
  const x = box.x + box.width / 2;
  await page.mouse.move(x, 400);
  await page.mouse.down();
  await page.mouse.move(x + 56, 400, { steps: 4 });
  await expect(handle(page)).toHaveAttribute("aria-valuenow", "344");
  expect(await sidebarWidth(page)).toBe(344);
  // Far past the smallest width it stops there; it doesn't collapse.
  await page.mouse.move(10, 400, { steps: 4 });
  expect(await sidebarWidth(page)).toBe(220);
  await expect(collapseButton(page)).toBeVisible();
  await page.mouse.up();
  expect(await page.evaluate(() => getSelection()!.toString())).toBe("");

  // Long names are cut off, not scrolled to.
  const sidebar = sidebarOf(page);
  await sidebar.getByRole("button", { name: `Expand ${subfolder}` }).click();
  for (const name of [folder, title]) {
    await expect(row(sidebar, name)).toBeInViewport({ ratio: 1 });
    expect(await row(sidebar, name).locator("span").evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  }
  expect(await sidebar.locator("nav").evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);

  await handle(page).focus();
  await page.keyboard.press("End");
  expect(await sidebarWidth(page)).toBe(400);
  await page.keyboard.press("Home");
  expect(await sidebarWidth(page)).toBe(220);
  await page.keyboard.press("ArrowRight");
  expect(await sidebarWidth(page)).toBe(236);

  // The server's HTML is already right, before any script has run.
  const served = async () => (await page.request.get("/")).text();
  expect(await served()).toContain("--sidebar-width:236px");
  await page.reload();
  expect(await sidebarWidth(page)).toBe(236);

  await collapse(page);
  expect(await served()).toMatch(/data-sidebar-dock[^>]*w-14/);
  await page.reload();
  expect(await sidebarWidth(page)).toBe(56);
  // Collapsing kept the width.
  await expand(page);
  expect(await sidebarWidth(page)).toBe(236);
});

test("collapsing it in a window of tabs makes room for the AI panel", async ({ page }) => {
  const { path } = await lectures();
  await login(page, "nina");
  await page.goto(path);
  await openAssistant(page);
  const textBox = main(page).getByRole("textbox", { name: "Ask about this transcript" });
  await textBox.fill("Kept across layouts");

  await page.setViewportSize({ width: 900, height: 800 });
  await expect(main(page).getByRole("tab", { name: "Transcript" })).toBeVisible();
  await expect(textBox).toBeHidden();

  await collapse(page);
  await expect(main(page).getByRole("tab")).toHaveCount(0);
  await expect(textBox).toHaveValue("Kept across layouts");

  await expand(page);
  await expect(main(page).getByRole("tab", { name: "Transcript" })).toBeVisible();
});

test("the shortcut does nothing while a dialog is open", async ({ page }) => {
  await login(page, "alice");
  await page.getByRole("button", { name: "New Folder" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await shortcut(page);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(collapseButton(page)).toBeVisible();
});

test("on a phone the menu stays as it is, whatever was chosen on a wide screen", async ({ page }) => {
  await login(page, "alice");
  await collapse(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(sidebarOf(page)).toHaveCount(0);
  await expect(handle(page)).toBeHidden();

  await shortcut(page);
  await page.getByRole("button", { name: "Open menu" }).click();
  const menu = page.getByRole("dialog", { name: "Menu" });
  await expect(menu.getByRole("link", { name: "Intro to Biology", exact: true })).toBeVisible();
  await expect(menu.getByRole("button", { name: /(Close sidebar|Lock sidebar open)/ })).toHaveCount(0);
  expect((await menu.getByRole("complementary").boundingBox())!.width).toBe(288);

  // The shortcut did nothing there: it is still collapsed when the window is wide again.
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(expandButton(page)).toBeVisible();
});
