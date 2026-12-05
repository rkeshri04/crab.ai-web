import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { login, openFolder } from "./support/app";
import { deepFolderName, ids } from "./support/data";
import { adminClient } from "./support/recording";

/** Renaming, moving and deleting from the three-dots menus. Each test makes the folders it changes. */

const main = (page: Page) => page.getByRole("main");
const sidebarOf = (page: Page) => page.getByRole("complementary");
const folderCard = (page: Page, name: string) => main(page).getByRole("list", { name: "Folders" }).getByRole("link", { name });
const recordingCard = (page: Page, title: string) => main(page).locator(".cursor-pointer", { hasText: title });
const row = (scope: Locator, name: string) => scope.getByRole("button", { name, exact: true });
const dots = (scope: Locator, name: string) => scope.getByRole("button", { name: `Actions for ${name}`, exact: true });
const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
const option = (page: Page, name: string) => page.getByRole("option", { name, exact: true });

/** Opens the dots in `scope` and picks an item from the menu. */
async function choose(scope: Locator, name: string, item: "Rename" | "Move to…" | "Delete") {
  await dots(scope, name).click();
  await scope.page().getByRole("menuitem", { name: item, exact: true }).click();
}

/** Arranges folders and recordings for Fern, with names no other test uses. */
async function arrange() {
  const admin = adminClient();
  const anchor = await admin.from("folders").select("user_id").eq("id", ids.fern.anchor).single().throwOnError();
  const user_id = anchor.data!.user_id;
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  return {
    named: (name: string) => `${name} ${stamp}`,
    async folder(name: string, parent_id: string | null = null) {
      const { data } = await admin.from("folders").insert({ user_id, parent_id, name }).select("id").single().throwOnError();
      return data!.id;
    },
    async recording(title: string, folder_id: string | null) {
      const { data } = await admin
        .from("recordings")
        .insert({ user_id, folder_id, title, language: "en", status: "ready", duration: 60 })
        .select("id")
        .single()
        .throwOnError();
      return data!.id;
    },
  };
}

const parentOfFolder = async (id: string) =>
  (await adminClient().from("folders").select("parent_id").eq("id", id).maybeSingle().throwOnError()).data?.parent_id;
const folderOfRecording = async (id: string) =>
  (await adminClient().from("recordings").select("folder_id").eq("id", id).single().throwOnError()).data!.folder_id;

test("a folder is renamed from its card, the sidebar and its page; a taken name is refused", async ({ page }) => {
  const data = await arrange();
  const [first, taken, second, third, fourth] = ["First", "Taken", "Second", "Third", "Fourth"].map(data.named);
  const id = await data.folder(first);
  await data.folder(taken);
  await login(page, "fern");

  await choose(main(page), first, "Rename");
  const dialog = page.getByRole("dialog", { name: "Rename folder" });
  const input = dialog.getByLabel("Folder name");
  // The current name is there, selected: typing replaces it.
  await expect(input).toBeFocused();
  await expect(input).toHaveValue(first);
  expect(await input.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, first.length]);

  await input.fill(`  ${taken.toUpperCase()} `);
  await dialog.getByRole("button", { name: "Rename", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveText("A folder with that name already exists here.");
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await input.fill("   ");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Rename", exact: true })).toBeDisabled();
  await input.fill(second);
  await input.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(folderCard(page, second)).toBeVisible();
  await expect(row(sidebarOf(page), second)).toBeVisible();
  await expect(page).toHaveURL("/");

  await choose(sidebarOf(page), second, "Rename");
  await input.fill(third);
  await dialog.getByRole("button", { name: "Rename", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(folderCard(page, third)).toBeVisible();

  await page.goto(`/f/${id}`);
  await choose(main(page), third, "Rename");
  await input.fill(fourth);
  await dialog.getByRole("button", { name: "Rename", exact: true }).click();
  await expect(heading(page, fourth)).toBeVisible();
  await expect(main(page).getByRole("navigation", { name: "Breadcrumb" })).toContainText(fourth);
});

test("the dots open a menu without opening the item, and work from the keyboard", async ({ page }) => {
  await login(page, "alice");
  const menu = page.getByRole("menu");

  for (const [scope, name, items] of [
    [main(page), "Lectures", ["Rename", "Move to…", "Delete"]],
    [main(page), "Intro to Biology", ["Move to…"]],
    [sidebarOf(page), "Seminars", ["Rename", "Move to…", "Delete"]],
    [sidebarOf(page), "Ethics Seminar", ["Move to…"]],
  ] as const) {
    await dots(scope, name).click();
    await expect(menu.getByRole("menuitem")).toHaveText([...items]);
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(page).toHaveURL("/");
  }

  const trigger = dots(sidebarOf(page), "Seminars");
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(menu.getByRole("menuitem", { name: "Rename" })).toBeFocused();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Rename folder" });
  await expect(dialog.getByLabel("Folder name")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  // Back where it started.
  await expect(trigger).toBeFocused();
});

test("with a mouse, the sidebar's dots show on hover and keyboard focus; cards always show them", async ({ page }) => {
  await login(page, "alice");
  await page.mouse.move(700, 5);
  const trigger = dots(sidebarOf(page), "Seminars");
  await expect(trigger).toHaveCSS("opacity", "0");
  await expect(dots(main(page), "Seminars")).toHaveCSS("opacity", "1");
  await row(sidebarOf(page), "Seminars").hover();
  await expect(trigger).toHaveCSS("opacity", "1");
  await page.mouse.move(700, 5);
  await expect(trigger).toHaveCSS("opacity", "0");
  // Tabbing from the row's name reaches its dots.
  await row(sidebarOf(page), "Seminars").focus();
  await page.keyboard.press("Tab");
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveCSS("opacity", "1");
});

test("a folder is moved from the sidebar and from a card", async ({ page }) => {
  const data = await arrange();
  const [source, child, target, clash] = ["Source", "Child", "Target", "Clash"].map(data.named);
  const sourceId = await data.folder(source);
  await data.folder(child, sourceId);
  const targetId = await data.folder(target);
  const clashId = await data.folder(clash);
  await data.folder(source.toLowerCase(), clashId);
  await login(page, "fern");

  await choose(sidebarOf(page), source, "Move to…");
  const dialog = page.getByRole("dialog", { name: `Move ${source}` });
  const picker = dialog.getByRole("combobox", { name: "Move to" });
  const move = dialog.getByRole("button", { name: "Move", exact: true });
  // It starts where the folder is, with nothing to do yet.
  await expect(picker).toHaveText("Home");
  await expect(move).toBeDisabled();

  await picker.click();
  await expect(option(page, source)).toBeDisabled();
  await expect(option(page, `${source} / ${child}`)).toBeDisabled();
  await expect(option(page, target)).toBeEnabled();
  await option(page, clash).click();
  await move.click();
  await expect(dialog.getByRole("alert")).toHaveText("A folder with that name already exists here.");
  await picker.click();
  await option(page, target).click();
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await move.click();
  await expect(dialog).toHaveCount(0);
  await expect(folderCard(page, source)).toHaveCount(0);
  await expect(folderCard(page, target)).toContainText("2 folders");
  expect(await parentOfFolder(sourceId)).toBe(targetId);

  // And back to Home, from its card inside the target.
  await openFolder(page, target);
  await choose(main(page).getByRole("list", { name: "Folders" }), source, "Move to…");
  await expect(picker).toHaveText(`Home / ${target}`);
  await picker.click();
  await option(page, "Home").click();
  await move.click();
  await expect(dialog).toHaveCount(0);
  await expect(main(page).getByText("This folder is empty.")).toBeVisible();
  expect(await parentOfFolder(sourceId)).toBeNull();
});

test("destinations that would nest too deep can't be chosen", async ({ page }) => {
  const data = await arrange();
  const level = (n: number) => data.named(`L${n}`);
  const path: string[] = [];
  let parent: string | null = null;
  for (let n = 1; n <= 9; n++) {
    parent = await data.folder(level(n), parent);
    path.push(level(n));
  }
  const pair = data.named("Pair");
  await data.folder(data.named("Inner"), await data.folder(pair));
  await login(page, "fern");

  await choose(main(page), pair, "Move to…");
  const dialog = page.getByRole("dialog", { name: `Move ${pair}` });
  await expect(dialog).toContainText("more than 10 levels deep");
  await dialog.getByRole("combobox", { name: "Move to" }).click();
  await expect(option(page, path.slice(0, 8).join(" / "))).toBeEnabled();
  await expect(option(page, path.join(" / "))).toBeDisabled();
});

test("a recording is moved from its card and from the sidebar", async ({ page }) => {
  const data = await arrange();
  const [from, to, title] = ["From", "To", "Wanderer"].map(data.named);
  const fromId = await data.folder(from);
  const toId = await data.folder(to);
  const id = await data.recording(title, fromId);
  await login(page, "fern");

  await choose(main(page), title, "Move to…");
  const dialog = page.getByRole("dialog", { name: `Move ${title}` });
  const picker = dialog.getByRole("combobox", { name: "Move to" });
  const move = dialog.getByRole("button", { name: "Move", exact: true });
  await expect(picker).toHaveText(`Home / ${from}`);
  await expect(move).toBeDisabled();
  await picker.click();
  await option(page, to).click();
  await move.click();
  await expect(dialog).toHaveCount(0);
  await expect(recordingCard(page, title)).toContainText(`Home / ${to}`);
  await expect(folderCard(page, to)).toContainText("1 rec.");
  await expect(page).toHaveURL("/");
  expect(await folderOfRecording(id)).toBe(toId);

  await choose(sidebarOf(page), title, "Move to…");
  await picker.click();
  await option(page, "Home").click();
  await move.click();
  await expect(dialog).toHaveCount(0);
  await expect(folderCard(page, to)).toContainText("empty");
  await expect(row(sidebarOf(page), title)).toBeVisible();
  expect(await folderOfRecording(id)).toBeNull();
});

test("deleting a folder asks first, says what happens, and keeps every recording", async ({ page }) => {
  const data = await arrange();
  const [top, middle, inner, bottom, first, second] = ["Top", "Middle", "Inner", "Bottom", "First", "Second"].map(data.named);
  const topId = await data.folder(top);
  const middleId = await data.folder(middle, topId);
  const innerId = await data.folder(inner, middleId);
  await data.folder(bottom, innerId);
  const firstId = await data.recording(first, middleId);
  const secondId = await data.recording(second, innerId);
  await login(page, "fern");
  await page.goto(`/f/${topId}`);

  // From a card.
  await choose(main(page).getByRole("list", { name: "Folders" }), middle, "Delete");
  const dialog = page.getByRole("dialog", { name: `Delete ${middle}?` });
  await expect(dialog).toContainText(`2 subfolders will be deleted. 2 recordings will move to ${top}.`);
  await expect(dialog.locator("em")).toHaveText(top);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  expect(await parentOfFolder(middleId)).toBe(topId);

  // Delete can't be pressed again while it runs.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  const hold = async (route: Route) => {
    if ("next-action" in route.request().headers()) await held;
    await route.fallback();
  };
  await page.route("**/f/**", hold);
  await choose(main(page).getByRole("list", { name: "Folders" }), middle, "Delete");
  const confirm = dialog.getByRole("button", { name: "Delete", exact: true });
  await confirm.click();
  await expect(confirm).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  release();
  await expect(dialog).toHaveCount(0);

  await expect(page).toHaveURL(`/f/${topId}`);
  await expect(recordingCard(page, first)).toBeVisible();
  await expect(recordingCard(page, second)).toBeVisible();
  await expect(row(sidebarOf(page), middle)).toHaveCount(0);
  expect(await parentOfFolder(innerId)).toBeUndefined();
  expect([await folderOfRecording(firstId), await folderOfRecording(secondId)]).toEqual([topId, topId]);

  // From the sidebar: a top-level folder's recordings go Home.
  await choose(sidebarOf(page), top, "Delete");
  const again = page.getByRole("dialog", { name: `Delete ${top}?` });
  await expect(again).toContainText("2 recordings will move to Home.");
  await expect(again).not.toContainText("subfolder");
  await again.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(again).toHaveCount(0);
  await expect(page).toHaveURL("/");
  await expect(recordingCard(page, first)).toBeVisible();
  expect(await folderOfRecording(firstId)).toBeNull();
});

test("deleting the open folder, or one above it, goes up", async ({ page }) => {
  const data = await arrange();
  const [top, middle, bottom] = ["Up top", "Up middle", "Up bottom"].map(data.named);
  const topId = await data.folder(top);
  const middleId = await data.folder(middle, topId);
  const bottomId = await data.folder(bottom, middleId);
  await login(page, "fern");
  await page.goto(`/f/${bottomId}`);

  // The open folder itself, from the page's header.
  await choose(main(page), bottom, "Delete");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("The folder is empty.");
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page).toHaveURL(`/f/${middleId}`);
  await expect(heading(page, middle)).toBeVisible();
  await expect(main(page).getByText("This folder is empty.")).toBeVisible();
  await expect(main(page).getByRole("alert")).toHaveCount(0);

  // A folder above the open one, from the sidebar.
  await choose(sidebarOf(page), top, "Delete");
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page).toHaveURL("/");
  await expect(row(sidebarOf(page), top)).toHaveCount(0);
  await expect(folderCard(page, top)).toHaveCount(0);
});

test("deleting the folder of the open recording stays on the recording", async ({ page }) => {
  const data = await arrange();
  const [folder, title] = ["Doomed", "Survivor"].map(data.named);
  const id = await data.recording(title, await data.folder(folder));
  await login(page, "fern");
  await page.goto(`/r/${id}`);
  const crumbs = main(page).getByRole("navigation", { name: "Breadcrumb" });
  await expect(crumbs.getByRole("link")).toHaveText(["Home", folder]);

  await choose(sidebarOf(page), folder, "Delete");
  await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(`/r/${id}`);
  await expect(crumbs.getByRole("link")).toHaveText(["Home"]);
});

test("a folder deleted elsewhere is reported in the dialog", async ({ page }) => {
  const data = await arrange();
  const name = data.named("Gone");
  const id = await data.folder(name);
  await login(page, "fern");

  await choose(sidebarOf(page), name, "Delete");
  const dialog = page.getByRole("dialog", { name: `Delete ${name}?` });
  await adminClient().from("folders").delete().eq("id", id).throwOnError();
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveText("That folder no longer exists.");
  // The data was read again behind it.
  await expect(folderCard(page, name)).toHaveCount(0);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
});

test("at the depth limit, the deepest folder can still be moved up", async ({ page }) => {
  await login(page, "dana");
  await page.goto(`/f/${ids.dana.chain[9]}`);
  await choose(main(page), deepFolderName(10), "Move to…");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Move to" }).click();
  await expect(option(page, "Home")).toBeEnabled();
  await expect(page.getByRole("option", { disabled: true })).toHaveCount(1); // only itself
});
