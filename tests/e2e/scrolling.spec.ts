import { expect, test, type Locator, type Page } from "@playwright/test";
import { accountButton, login } from "./support/app";
import { arrange, heading, main, sidebarOf } from "./support/arrange";
import { ids } from "./support/data";

/** Long lists scroll on their own: the sidebar, top bar and page headers stay where they are. */

const documentScroll = (page: Page) => page.evaluate(() => [document.documentElement.scrollHeight - window.innerHeight, window.scrollY]);

/** Wheels down over the page until `last` shows, and checks that `fixed` stayed put. */
async function scrollsAlone(page: Page, last: Locator, fixed: Locator[]) {
  const tops = () => Promise.all(fixed.map(async (item) => (await item.boundingBox())!.y));
  // Measured only once shown: while the page loads, there is nothing to measure.
  for (const item of fixed) await expect(item).toBeVisible();
  await expect(last).not.toBeInViewport();
  const before = await tops();
  await main(page).hover();
  await expect(async () => {
    await page.mouse.wheel(0, 2000);
    await expect(last).toBeInViewport({ timeout: 500 });
  }).toPass();
  expect(await tops()).toEqual(before);
  expect(await documentScroll(page)).toEqual([0, 0]);
}

async function longFolder() {
  const data = await arrange(ids.fern.anchor);
  const folder = data.named("Long");
  const folderId = await data.folder(folder);
  const titles = Array.from({ length: 15 }, (_, i) => data.named(`Row ${i}`));
  for (const title of titles) await data.recording(title, folderId);
  return { data, folder, folderId, titles };
}

for (const height of [800, 500]) {
  test(`the sidebar's recordings ${height === 800 ? "scroll alone" : "scroll with the rest"} at ${height} px tall`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height });
    const { folderId, titles } = await longFolder();
    await login(page, "fern");
    await page.goto(`/f/${folderId}`);

    const sidebar = sidebarOf(page);
    const button = (name: string) => sidebar.getByRole("button", { name, exact: true });
    const link = (name: string) => sidebar.getByRole("link", { name, exact: true });
    const fixed = [link("Dashboard"), button("Recordings"), link("Trash")];
    const last = link(titles[0]);
    for (const item of fixed.slice(0, 2)) await expect(item).toBeVisible();
    await expect(last).not.toBeInViewport();
    const tops = () => Promise.all(fixed.map(async (item) => (await item.boundingBox())!.y));
    const before = await tops();

    // Over the tree when it scrolls itself; otherwise anywhere in the sidebar.
    const heading = (await button("Recordings").boundingBox())!;
    if (height === 800) await page.mouse.move(heading.x + 20, heading.y + 60);
    else await link("Dashboard").hover();
    await expect(async () => {
      await page.mouse.wheel(0, 200);
      await expect(last).toBeInViewport({ timeout: 500 });
    }).toPass();

    if (height === 800) expect(await tops()).toEqual(before);
    else expect(await tops()).not.toEqual(before);
    expect(await documentScroll(page)).toEqual([0, 0]);
  });
}

for (const viewport of [
  { width: 1440, height: 700 },
  { width: 390, height: 844 },
]) {
  test.describe(`${viewport.width} px wide`, () => {
    test.use({ viewport });
    const frame = (page: Page) => (viewport.width < 768 ? page.getByRole("button", { name: "Open menu" }) : accountButton(page));

    test("only a folder's list scrolls", async ({ page }) => {
      const { folder, folderId, titles } = await longFolder();
      await login(page, "fern");
      await page.goto(`/f/${folderId}`);
      // Newest first, so the first one made is last.
      await scrollsAlone(page, main(page).getByText(titles[0]), [frame(page), heading(page, folder), main(page).getByRole("button", { name: "New Recording" })]);
    });

    test("only the Trash list scrolls", async ({ page }) => {
      const { data, titles } = await longFolder();
      for (const title of titles) await data.trashed("recordings", await data.recording(title, null));
      await login(page, "fern");
      await page.goto("/trash");
      // Other tests share this user's Trash, so aim for whatever is at the end of it.
      await scrollsAlone(page, main(page).getByRole("list", { name: "Items in Trash" }).getByRole("listitem").last(), [
        frame(page),
        heading(page, "Trash"),
        main(page).getByRole("button", { name: "Empty Trash" }),
      ]);
    });
  });
}
