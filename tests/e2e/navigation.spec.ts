import { expect, test, type Locator, type Page } from "@playwright/test";
import { accountButton, chooseFromAccountMenu, login, openFolder } from "./support/app";
import { arrange, folderCard, heading, main, sidebarOf } from "./support/arrange";
import { ids } from "./support/data";

/** Every way of opening a page shows at once that it has started, and stops showing it when the page arrives. */

const bar = (page: Page) => page.getByRole("progressbar", { name: "Loading page" });
const sidebarLink = (page: Page, name: string) => sidebarOf(page).getByRole("link", { name, exact: true });

/** A navigation asks for the page's data with this header; loading a document doesn't. */
const isPageData = (headers: Record<string, string>) => headers["rsc"] === "1";

/** Holds back the server's answer for one page until the returned function is called. */
async function hold(page: Page, pathname: string) {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route(
    (url) => url.pathname === pathname,
    async (route) => {
      if (!isPageData(route.request().headers())) return route.fallback();
      await released;
      await route.continue();
    },
  );
  return release;
}

/** With the answer held back, the bar and the link say so; both go once the page is there. */
async function expectFeedback(page: Page, link: Locator, release: () => void, arrived: Locator) {
  await expect(link).toHaveAttribute("data-pending", "true");
  await expect(bar(page)).toBeVisible();
  release();
  await expect(arrived).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
  await expect(page.locator("[data-pending]")).toHaveCount(0);
}

test("a sidebar link shows the way there until the page arrives", async ({ page }) => {
  await login(page, "alice");
  const release = await hold(page, `/f/${ids.alice.lectures}`);

  const link = sidebarLink(page, "Lectures");
  await link.click();
  // The highlight moves before the server has answered.
  await expect(link).toHaveAttribute("aria-current", "page");
  await expect(page).toHaveURL("/");
  await expectFeedback(page, link, release, heading(page, "Lectures"));
});

test("a folder card and a recording card show it too, and a recording card opens with Enter", async ({ page }) => {
  await login(page, "alice");

  let release = await hold(page, `/f/${ids.alice.lectures}`);
  const folder = folderCard(page, "Lectures");
  await folder.click();
  await expectFeedback(page, folder, release, heading(page, "Lectures"));

  // The only way a keyboard has into a recording from here.
  const card = main(page).getByRole("link", { name: "Intro to Biology", exact: true });
  const href = await card.getAttribute("href");
  release = await hold(page, href!);
  await card.focus();
  await page.keyboard.press("Enter");
  await expectFeedback(page, card, release, page.getByText("Duration:"));
  await expect(page).toHaveURL(href!);
});

test("a chat in the list shows it", async ({ page }) => {
  const data = await arrange(ids.nina.folder);
  const title = data.named("Held back");
  const chatId = await data.chat(title, ["A question", "An answer"]);
  await login(page, "nina");
  await sidebarLink(page, "Chat").click();

  const row = main(page).getByRole("link", { name: title });
  const release = await hold(page, `/c/${chatId}`);
  await row.click();
  await expectFeedback(page, row, release, heading(page, title));
});

test("a breadcrumb menu and Settings show it", async ({ page }) => {
  await login(page, "alice");
  await openFolder(page, "Lectures");

  let release = await hold(page, "/");
  await main(page).getByRole("navigation", { name: "Breadcrumb" }).getByRole("button", { name: "Home", exact: true }).click();
  await page.getByRole("menuitem", { name: "Open Home", exact: true }).click();
  await expect(bar(page)).toBeVisible();
  release();
  await expect(folderCard(page, "Lectures")).toBeVisible();
  await expect(bar(page)).toHaveCount(0);

  release = await hold(page, "/settings");
  await chooseFromAccountMenu(page, "Settings");
  await expect(bar(page)).toBeVisible();
  release();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
});

test("starting a recording shows it, without moving the sidebar's highlight", async ({ page }) => {
  await login(page, "nina");
  await openFolder(page, "Drafts");
  const release = await hold(page, "/recording");

  await page.getByRole("button", { name: "New Recording" }).click();
  await page.getByLabel("Recording Title").fill(`Held ${Date.now()}`);
  await page.getByRole("button", { name: "Start Transcribing" }).click();

  await expect(bar(page)).toBeVisible();
  await expect(sidebarLink(page, "Drafts")).toHaveAttribute("aria-current", "page");
  release();
  await expect(page.getByRole("button", { name: "Stop & Save" })).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
});

test("a second click while the first page is loading ends on the second page", async ({ page }) => {
  await login(page, "alice");
  const release = await hold(page, `/f/${ids.alice.lectures}`);

  await sidebarLink(page, "Lectures").click();
  await expect(bar(page)).toBeVisible();
  await sidebarLink(page, "Trash").click();
  release();

  await expect(heading(page, "Trash")).toBeVisible();
  await expect(page).toHaveURL("/trash");
  await expect(sidebarLink(page, "Trash")).toHaveAttribute("aria-current", "page");
  await expect(bar(page)).toHaveCount(0);
});

test("a failed request doesn't leave the bar running", async ({ page }) => {
  await login(page, "alice");
  await page.route(
    (url) => url.pathname === `/f/${ids.alice.lectures}`,
    (route) => (isPageData(route.request().headers()) ? route.abort() : route.fallback()),
  );

  await sidebarLink(page, "Lectures").click();

  // Next.js falls back to loading the whole document.
  await expect(heading(page, "Lectures")).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
});

test("opening a link in a new tab leaves this page alone", async ({ page, context }) => {
  await login(page, "alice");

  const opened = context.waitForEvent("page");
  await sidebarLink(page, "Lectures").click({ modifiers: ["ControlOrMeta"] });
  await expect(await opened).toHaveURL(`/f/${ids.alice.lectures}`);

  await expect(page).toHaveURL("/");
  await expect(page.locator("[data-pending]")).toHaveCount(0);
  await accountButton(page).click();
  await expect(page.getByRole("menuitem", { name: "Settings" })).toHaveAttribute("href", "/settings");
});

test("with reduced motion the bar stands still", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await login(page, "alice");
  const release = await hold(page, "/trash");

  await sidebarLink(page, "Trash").click();

  await expect(bar(page).locator("div")).toHaveCSS("animation-name", "none");
  await expect(sidebarLink(page, "Trash")).toHaveCSS("animation-name", "none");
  release();
  await expect(heading(page, "Trash")).toBeVisible();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("following a link closes the menu and shows the bar", async ({ page }) => {
    await login(page, "alice");
    const release = await hold(page, `/f/${ids.alice.lectures}`);

    await page.getByRole("button", { name: "Open menu" }).click();
    const menu = page.getByRole("dialog", { name: "Menu" });
    await menu.getByRole("link", { name: "Lectures", exact: true }).click();

    await expect(menu).toHaveCount(0);
    await expect(bar(page)).toBeVisible();
    release();
    await expect(heading(page, "Lectures")).toBeVisible();
    await expect(bar(page)).toHaveCount(0);
  });
});
