import { expect, test, type Locator, type Page } from "@playwright/test";
import { login, shot } from "./support/app";
import { arrange, heading, main } from "./support/arrange";
import { ids } from "./support/data";

/**
 * Every page has a loading screen shaped like it, shown while the server is
 * still answering. Run with `pnpm e2e:loading` (see playwright.loading.config.ts).
 */

const UNKNOWN = "00000000-0000-4000-8000-000000000000";

type NextRouter = { prefetch: (href: string) => void; push: (href: string) => void };

/** Waits until nothing has been asked for, or answered, for a moment: preloading is over. */
async function quiet(page: Page) {
  let last = Date.now();
  const touch = () => (last = Date.now());
  page.on("request", touch).on("requestfinished", touch);
  await expect.poll(() => Date.now() - last).toBeGreaterThan(500);
  page.off("request", touch).off("requestfinished", touch);
}

/**
 * Opens a page with the server's answer held back until the returned function
 * is called. The loading screen is preloaded first, as a link on screen would
 * have; asking the router also reaches the pages no link leads to.
 */
async function openHeld(page: Page, href: string) {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route(
    (url) => url.pathname === href,
    async (route) => {
      const headers = route.request().headers();
      // Only the navigation is held: preloading is what brings the loading screen.
      const isNavigation = headers["rsc"] === "1" && !headers["next-router-prefetch"] && !headers["next-router-segment-prefetch"];
      if (isNavigation) await released;
      await route.fallback();
    },
  );
  await page.evaluate((to) => (window as unknown as { next: { router: NextRouter } }).next.router.prefetch(to), href);
  await quiet(page);
  await page.evaluate((to) => (window as unknown as { next: { router: NextRouter } }).next.router.push(to), href);
  return release;
}

/** The one message a screen reader hears while a page is loading. */
async function expectLoading(page: Page, message: string) {
  await expect(page.getByRole("status").filter({ hasText: /Loading|Starting/ })).toHaveText(message);
}

/** Lets the held page arrive, and waits until it has replaced the loading screen. */
async function arrive(page: Page, release: () => void) {
  release();
  await expect(page.getByRole("status").filter({ hasText: /Loading|Starting/ })).toHaveCount(0);
}

const top = async (locator: Locator) => Math.round((await locator.boundingBox())!.y);

test("the dashboard is shown from what the browser has, with its actions held back", async ({ page }) => {
  await login(page, "alice");
  await arrive(page, await openHeld(page, "/trash"));

  const release = await openHeld(page, "/");
  await expectLoading(page, "Loading your dashboard…");
  const newFolder = main(page).getByRole("button", { name: "New Folder" });
  await expect(newFolder).toBeDisabled();
  await expect(main(page).getByRole("link", { name: "Intro to Biology", exact: true })).toBeVisible();
  const before = await top(newFolder);
  await shot(page, "loading-dashboard");

  await arrive(page, release);
  await expect(newFolder).toBeEnabled();
  expect(await top(newFolder)).toBe(before);
});

test("a folder the browser has is shown, and one it doesn't have gets a skeleton", async ({ page }) => {
  const data = await arrange(ids.nina.folder);
  await login(page, "nina");

  let release = await openHeld(page, `/f/${ids.nina.folder}`);
  await expectLoading(page, "Loading folder…");
  await expect(main(page).getByRole("button", { name: "New Folder" })).toBeDisabled();
  await arrive(page, release);
  await expect(main(page).getByRole("button", { name: "New Folder" })).toBeEnabled();

  // Made after the dashboard data was read.
  const name = data.named("Made elsewhere");
  const folderId = await data.folder(name);
  release = await openHeld(page, `/f/${folderId}`);
  await expectLoading(page, "Loading folder…");
  await expect(main(page).getByRole("button")).toHaveCount(0);
  release();
  await expect(heading(page, name)).toBeVisible();
});

test("a recording keeps its place, with the assistant held back", async ({ page }) => {
  const data = await arrange(ids.nina.folder);
  const title = data.named("A long lecture");
  const id = await data.recording(title, ids.nina.folder);
  await data.transcript(id, "The lecture goes on. ".repeat(400));
  await login(page, "nina");

  const release = await openHeld(page, `/r/${id}`);
  await expectLoading(page, "Loading transcript...");
  // On a phone the assistant is behind its tab, which can't be chosen yet.
  const narrow = page.viewportSize()!.width < 768;
  const summarize = main(page).getByRole("button", { name: "Summarize", includeHidden: true });
  await expect(main(page).getByRole("textbox", { name: "Ask about this transcript", includeHidden: true })).toBeDisabled();
  await expect(summarize).toBeDisabled();
  await expect(page.getByText("No conversation yet")).toHaveCount(0);
  if (narrow) await expect(main(page).getByRole("tab", { name: "Assistant" })).toBeDisabled();
  // Where there is room, the panel is closed until it is opened.
  const second = narrow ? main(page).getByRole("tab", { name: "Assistant" }) : main(page).getByRole("button", { name: "Open AI assistant" });
  if (!narrow) await expect(second).toBeDisabled();
  const before = [await top(heading(page, title)), await top(second)];

  await arrive(page, release);
  await expect(summarize).toBeEnabled();
  expect([await top(heading(page, title)), await top(second)]).toEqual(before);
});

/** Screenshots show the seeded lecture: an arranged one is named differently on every run. */
test("the loading screen of a recording", async ({ page }) => {
  await login(page, "alice");
  const card = main(page).getByRole("link", { name: "Intro to Biology", exact: true });
  await openHeld(page, (await card.getAttribute("href"))!);
  await expectLoading(page, "Loading transcript...");
  await shot(page, "loading-recording", { asShown: true });
});

test("a recording the browser doesn't have gets a whole skeleton", async ({ page }) => {
  const data = await arrange(ids.nina.folder);
  await login(page, "nina");
  const title = data.named("Recorded elsewhere");
  const id = await data.recording(title, ids.nina.folder);

  const release = await openHeld(page, `/r/${id}`);
  await expectLoading(page, "Loading recording…");
  await expect(main(page).getByRole("button", { name: "Summarize", includeHidden: true })).toBeDisabled();
  release();
  await expect(heading(page, title)).toBeVisible();
});

test("the Planner and Trash show their header and rows to come", async ({ page }) => {
  await login(page, "alice");

  for (const { href, name, message } of [
    { href: "/planner", name: "Planner", message: "Loading your Planner…" },
    { href: "/trash", name: "Trash", message: "Loading Trash…" },
  ]) {
    const release = await openHeld(page, href);
    await expectLoading(page, message);
    await expect(main(page).getByRole("button")).toHaveCount(0);
    const before = await top(heading(page, name));
    await shot(page, `loading-${name.toLowerCase()}`);
    await arrive(page, release);
    expect(await top(heading(page, name))).toBe(before);
  }
});

test("the new chat page and a saved chat show their shapes", async ({ page }) => {
  const data = await arrange(ids.nina.folder);
  const title = data.named("Saved earlier");
  const chatId = await data.chat(title, ["A question", "An answer"]);
  await login(page, "nina");

  let release = await openHeld(page, "/chat");
  await expectLoading(page, "Loading chat…");
  await expect(main(page).getByRole("textbox")).toHaveCount(0);
  await arrive(page, release);
  await expect(main(page).getByRole("textbox", { name: "Message" })).toBeVisible();

  release = await openHeld(page, `/c/${chatId}`);
  await expectLoading(page, "Loading chat…");
  // The title is already here, from the chat list.
  await expect(heading(page, title)).toBeVisible();
  const composer = main(page).getByRole("textbox", { name: "Message" });
  await expect(composer).toBeDisabled();
  const before = [await top(heading(page, title)), await top(composer)];
  await arrive(page, release);
  await expect(composer).toBeEnabled();
  expect([await top(heading(page, title)), await top(composer)]).toEqual(before);
});

test("the live session starts full screen", async ({ page }) => {
  await login(page, "alice");
  const release = await openHeld(page, "/recording");

  await expectLoading(page, "Starting…");
  await expect(page.locator("[data-app-shell]")).toHaveCount(0);
  await shot(page, "loading-session", { asShown: true });

  // Opened without a session, so it goes back to the dashboard.
  release();
  await expect(main(page).getByRole("button", { name: "New Folder" })).toBeEnabled();
});

/** An id nobody has shows what a page the browser knows nothing about looks like while it loads. */
test("the skeletons of the chat pages, a folder and a recording", async ({ page }) => {
  await login(page, "alice");

  for (const { href, name, message } of [
    { href: "/chat", name: "chat", message: "Loading chat…" },
    { href: `/c/${UNKNOWN}`, name: "saved-chat", message: "Loading chat…" },
    { href: `/f/${UNKNOWN}`, name: "folder", message: "Loading folder…" },
    { href: `/r/${UNKNOWN}`, name: "unknown-recording", message: "Loading recording…" },
  ]) {
    await page.goto("/");
    await openHeld(page, href);
    await expectLoading(page, message);
    await shot(page, `loading-${name}`, { asShown: true });
    await page.unrouteAll({ behavior: "ignoreErrors" });
  }
});

test("an unknown id still ends on the 404 page", async ({ page }) => {
  await login(page, "alice");

  for (const href of [`/r/${UNKNOWN}`, `/f/${UNKNOWN}`, `/c/${UNKNOWN}`]) {
    await page.goto("/");
    await (await openHeld(page, href))();
    await expect(page.getByText("Oops! Page not found")).toBeVisible();
  }
});
