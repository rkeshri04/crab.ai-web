import { expect, test, type Page } from "@playwright/test";
import { RECORDING_RELEASED_EVENT } from "../../src/lib/recording/recordingLock";
import { chooseFromAccountMenu, login, openFolder } from "./support/app";
import { deepFolderName, ids, transcripts } from "./support/data";
import { openAssistant } from "./support/layout";
import { adminClient } from "./support/recording";

const main = (page: Page) => page.getByRole("main");
const sidebarOf = (page: Page) => page.getByRole("complementary");
const folderCard = (page: Page, name: string) => main(page).getByRole("list", { name: "Folders" }).getByRole("link", { name });
const breadcrumbs = (page: Page) => main(page).getByRole("navigation", { name: "Breadcrumb" });
const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });

/** Goes to a crumb's folder through its menu. */
async function openCrumb(page: Page, name: string) {
  // The loading page gives way to the real one, which closes a menu opened on it.
  await expect(main(page).getByText("Loading transcript...")).toHaveCount(0);
  const newFolder = main(page).getByRole("button", { name: "New Folder" });
  if (await newFolder.count()) await expect(newFolder).toBeEnabled();
  await breadcrumbs(page).getByRole("button", { name, exact: true }).click();
  await page.getByRole("menuitem", { name: `Open ${name}`, exact: true }).click();
}

/** Creates a folder inside the one being shown. */
async function createFolder(page: Page, name: string) {
  await main(page).getByRole("button", { name: "New Folder" }).click();
  const dialog = page.getByRole("dialog", { name: "Create new folder" });
  await dialog.getByLabel("Folder name").fill(name);
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

test("the top level shows its folders and every recording; a folder shows what is directly in it", async ({ page }) => {
  await login(page, "alice");
  for (const title of ["Intro to Biology", "Cell Structure", "Ethics Seminar", "Lab Safety"]) {
    await expect(main(page).getByText(title)).toBeVisible();
  }
  // Cards count what is in a folder at every depth.
  await expect(folderCard(page, "Lectures")).toContainText("3 folders · 3 rec.");
  await expect(folderCard(page, "Seminars")).toContainText("1 rec.");
  await expect(folderCard(page, "Week 1")).toHaveCount(0);
  await expect(main(page).getByRole("button", { name: "New Recording" })).toBeEnabled();
  // At the top level, every recording says where it is.
  const card = (title: string) => main(page).locator(".cursor-pointer", { hasText: title });
  await expect(card("Lab Safety")).toContainText("Home / Lectures / Week 1 / Day 1");
  await expect(card("Ethics Seminar")).toContainText("Home / Seminars");

  await openFolder(page, "Lectures");
  await expect(page).toHaveURL(`/f/${ids.alice.lectures}`);
  await expect(breadcrumbs(page).getByText("Lectures")).toHaveAttribute("aria-current", "page");
  await expect(folderCard(page, "Week 1")).toContainText("1 folder · 1 rec.");
  await expect(folderCard(page, "Week 2")).toContainText("empty");
  await expect(main(page).getByText("Intro to Biology")).toBeVisible();
  await expect(main(page).locator(".cursor-pointer", { hasText: "Intro to Biology" })).not.toContainText("Home / Lectures");
  await expect(main(page).getByText("Lab Safety")).toHaveCount(0); // two levels further down
  await expect(main(page).getByText("Ethics Seminar")).toHaveCount(0);
  await expect(main(page).getByRole("button", { name: "New Recording" })).toBeEnabled();

  await openFolder(page, "Week 2");
  await expect(main(page).getByText("This folder is empty.")).toBeVisible();
});

test("subfolders can be created and moved around in; the URL keeps the place", async ({ page }) => {
  await login(page, "tess");
  const top = `test-a ${Date.now()}`;

  await createFolder(page, top);
  await openFolder(page, top);
  const topUrl = page.url();
  await createFolder(page, "sub-a");
  await openFolder(page, "sub-a");
  const subUrl = page.url();

  await main(page).getByRole("button", { name: "New Folder" }).click();
  await expect(page.getByRole("dialog")).toContainText(`It will be created in Home / ${top} / sub-a.`);
  await page.keyboard.press("Escape");
  await createFolder(page, "sub-sub-a");
  await expect(folderCard(page, "sub-sub-a")).toContainText("empty");
  // The sidebar has it too, once its parent is expanded (the ones above the open folder already are).
  await sidebarOf(page).getByRole("button", { name: "Expand sub-a", exact: true }).click();
  await expect(sidebarOf(page).getByRole("link", { name: "sub-sub-a", exact: true })).toBeVisible();

  await openFolder(page, "sub-sub-a");
  await page.reload();
  await expect(heading(page, "sub-sub-a")).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(subUrl);
  await expect(heading(page, "sub-a")).toBeVisible();

  await openCrumb(page, top);
  await expect(page).toHaveURL(topUrl);
  await expect(folderCard(page, "sub-a")).toContainText("1 folder");
  await openCrumb(page, "Home");
  await expect(page).toHaveURL("/");
  await expect(folderCard(page, top)).toContainText("2 folders");
  await expect(folderCard(page, "sub-a")).toHaveCount(0);
});

test("a duplicate folder name is refused in the dialog", async ({ page }) => {
  await login(page, "tess");
  const name = `Twice ${Date.now()}`;
  await createFolder(page, name);

  await main(page).getByRole("button", { name: "New Folder" }).click();
  const dialog = page.getByRole("dialog", { name: "Create new folder" });
  await dialog.getByLabel("Folder name").fill(`  ${name.toUpperCase()} `);
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveText("A folder with that name already exists here.");

  // Typing clears the error, and so does reopening.
  await dialog.getByLabel("Folder name").fill(`${name} b`);
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await main(page).getByRole("button", { name: "New Folder" }).click();
  await expect(dialog.getByLabel("Folder name")).toHaveValue("");

  // The same name is fine one level down.
  await page.keyboard.press("Escape");
  await openFolder(page, name);
  await createFolder(page, name);
  await expect(folderCard(page, name)).toBeVisible();
});

test("a folder deleted elsewhere says so once the data is read again", async ({ page }) => {
  await login(page, "tess");
  const name = `Short lived ${Date.now()}`;
  await createFolder(page, name);
  await openFolder(page, name);

  await adminClient().from("folders").delete().eq("name", name).throwOnError();
  // Any refresh of the dashboard data will do; leaving a recording causes one.
  await page.evaluate((event) => void window.dispatchEvent(new Event(event)), RECORDING_RELEASED_EVENT);
  await expect(main(page).getByRole("alert")).toHaveText("That folder no longer exists.");
  await main(page).getByRole("link", { name: "Return to Home" }).click();
  await expect(page).toHaveURL("/");
});

test("at the depth limit, New Folder is disabled and says why", async ({ page }) => {
  await login(page, "dana");
  await page.goto(`/f/${ids.dana.chain[8]}`);
  await expect(main(page).getByRole("button", { name: "New Folder" })).toBeEnabled();

  await folderCard(page, deepFolderName(10)).click();
  await expect(heading(page, deepFolderName(10))).toBeVisible();
  const create = main(page).getByRole("button", { name: "New Folder" });
  await expect(create).toBeDisabled();
  await expect(create).toHaveAccessibleDescription("Folders can't be nested more than 10 levels deep.");
});

test("a recording in no folder is listed at the top level and below the sidebar tree", async ({ page }) => {
  await login(page, "dana");
  await expect(main(page).locator(".cursor-pointer", { hasText: "Unfiled Note" })).toContainText("Home");
  await sidebarOf(page).getByRole("link", { name: "Unfiled Note", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Unfiled Note" })).toBeVisible();
  await expect(breadcrumbs(page).getByRole("button")).toHaveText(["Home"]);
});

test("recording card shows preview, date and duration", async ({ page }) => {
  await login(page, "alice");
  const card = main(page).locator(".cursor-pointer", { hasText: "Intro to Biology" });
  await expect(card).toContainText(transcripts.biology[0].slice(0, 60));
  await expect(card).toContainText("01/12/2026");
  await expect(card).toContainText("13 min"); // 754 s
  await expect(card).not.toContainText("Not saved");
});

test("no folders: New Recording is disabled and an alert explains why", async ({ page }) => {
  await login(page, "erin");
  await expect(page.getByText("Create a folder first")).toBeVisible();
  await expect(page.getByRole("button", { name: "New Recording" })).toBeDisabled();
});

test("a recording has breadcrumbs to its folder", async ({ page }) => {
  await login(page, "alice");
  await main(page).getByText("Lab Safety").click();
  await expect(page.getByRole("heading", { name: "Lab Safety" })).toBeVisible();
  // Unlike on a folder page, the last crumb is a menu too: the page is inside that folder.
  await expect(breadcrumbs(page).getByRole("button")).toHaveText(["Home", "Lectures", "Week 1", "Day 1"]);
  await breadcrumbs(page).getByRole("button", { name: "Day 1" }).click();
  await expect(page.getByRole("menuitem", { name: "Lab Safety" })).toHaveAttribute("aria-current", "page");
  await page.keyboard.press("Escape");

  // Subfolders open to the side, from the keyboard too.
  await breadcrumbs(page).getByRole("button", { name: "Lectures" }).press("Enter");
  await page.getByRole("menuitem", { name: "Week 1" }).press("ArrowRight");
  await expect(page.getByRole("menuitem", { name: "Open Week 1" })).toBeVisible();
  await page.keyboard.press("Escape");

  await openCrumb(page, "Day 1");
  await expect(page).toHaveURL(`/f/${ids.alice.day1}`);
});

test("creating a folder adds it to the grid and the sidebar", async ({ page }) => {
  await login(page, "mia");
  await expect(main(page).getByRole("button", { name: "New Recording" })).toBeDisabled();

  const name = `Folder ${Date.now()}`;
  await createFolder(page, name);

  // With a folder to save into, recording is possible from the top level too.
  await expect(main(page).getByRole("button", { name: "New Recording" })).toBeEnabled();
  await expect(folderCard(page, name)).toBeVisible();
  await expect(sidebarOf(page).getByRole("link", { name, exact: true })).toBeVisible();
  await openFolder(page, name);
  await expect(main(page).getByRole("button", { name: "New Recording" })).toBeEnabled();
});

test("sidebar: sections and folders collapse, and items navigate", async ({ page }) => {
  await login(page, "alice");
  const sidebar = sidebarOf(page);
  const button = (name: string) => sidebar.getByRole("button", { name, exact: true });
  const link = (name: string) => sidebar.getByRole("link", { name, exact: true });

  // Top-level folders start expanded, deeper ones collapsed.
  await expect(link("Intro to Biology")).toBeVisible();
  await expect(link("Week 1")).toBeVisible();
  await expect(link("Day 1")).toHaveCount(0);
  await expect(button("Collapse Lectures")).toHaveAttribute("aria-expanded", "true");
  await button("Collapse Lectures").click();
  await expect(link("Intro to Biology")).toHaveCount(0);
  await button("Expand Lectures").click();
  await expect(link("Intro to Biology")).toBeVisible();

  // "Recordings" header collapses the whole tree
  await button("Recordings").click();
  await expect(link("Lectures")).toHaveCount(0);
  await button("Recordings").click();

  // A name opens the folder
  await link("Lectures").click();
  await expect(page).toHaveURL(`/f/${ids.alice.lectures}`);
  await expect(link("Lectures")).toHaveAttribute("aria-current", "page");
  await expect(heading(page, "Lectures")).toBeVisible();

  // Navigate to a recording, settings, and back to the dashboard
  await link("Ethics Seminar").click();
  await expect(page).toHaveURL(/\/r\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Ethics Seminar" })).toBeVisible();
  await expect(page.getByText(transcripts.ethics[0])).toBeVisible();

  await chooseFromAccountMenu(page, "Settings");
  await expect(page).toHaveURL("/settings");
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

  await link("Home").click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { name: "Good morning, Alice" })).toBeVisible();
});

test("opening a nested recording expands the folders leading to it", async ({ page }) => {
  await login(page, "alice");
  await main(page).getByText("Lab Safety").click();
  await expect(sidebarOf(page).getByRole("link", { name: "Lab Safety", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(sidebarOf(page).getByRole("button", { name: "Collapse Day 1" })).toBeVisible();
});

test("recording detail joins all chunks in order", async ({ page }) => {
  await login(page, "alice");
  await main(page).getByText("Intro to Biology").click();
  await expect(page.getByRole("heading", { name: "Intro to Biology" })).toBeVisible();
  await expect(page.getByText("English", { exact: true })).toBeVisible(); // language badge
  await expect(page.getByText("Duration:")).toContainText("12:34");
  const transcript = page.locator(".whitespace-pre-line");
  await expect(transcript).toContainText(transcripts.biology.at(-1)!); // loads asynchronously
  const body = await transcript.innerText();
  const positions = transcripts.biology.map((t) => body.indexOf(t));
  expect(positions.every((p) => p >= 0)).toBe(true);
  expect(positions).toEqual([...positions].sort((a, b) => a - b));
});

test("New Recording creates the recording and opens the live session", async ({ page }) => {
  await login(page, "nina");
  await openFolder(page, "Drafts");
  const title = `Draft ${Date.now()}`;
  await page.getByRole("button", { name: "New Recording" }).click();
  await page.getByLabel("Recording Title").fill(title);
  await page.getByRole("button", { name: "Start Transcribing" }).click();
  await expect(page).toHaveURL("/recording");

  // The row exists (status "recording") and is in the open folder.
  await page.goto(`/f/${ids.nina.folder}`);
  const card = page.getByRole("main").locator(".cursor-pointer", { hasText: title });
  await expect(card).toContainText("recording");
  await expect(page.getByRole("complementary").getByRole("link", { name: title, exact: true })).toBeVisible();
});

test("an unknown or someone else's recording shows the 404 page", async ({ page }) => {
  // The 404 content fills the main area and the sidebar stays, so the user can navigate away.
  await login(page, "alice");
  for (const path of [`/r/${ids.ava.recording}`, "/r/00000000-0000-4000-8000-000000000000", "/r/not-an-id"]) {
    await page.goto(path);
    await expect(main(page).getByText("Oops! Page not found")).toBeVisible();
    await expect(page.getByText("Cell Energy")).toHaveCount(0); // nothing of ava's leaks
  }
  await page.getByRole("complementary").getByRole("link", { name: "Home", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Good morning, Alice" })).toBeVisible();
});

test("an unknown or someone else's folder shows the 404 page", async ({ page }) => {
  await login(page, "alice");
  for (const path of [`/f/${ids.ava.folder}`, "/f/00000000-0000-4000-8000-000000000000", "/f/not-an-id"]) {
    await page.goto(path);
    await expect(main(page).getByText("Oops! Page not found")).toBeVisible();
    await expect(page.getByText("Cell Energy")).toHaveCount(0);
  }
});

test("no Content-Security-Policy violations on the signed-in screens", async ({ page }) => {
  const violations: string[] = [];
  page.on("console", (m) => void (/Content.Security.Policy/i.test(m.text()) && violations.push(m.text())));
  await login(page, "alice");

  await page.getByRole("button", { name: "New Folder" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await main(page).getByText("Intro to Biology").click();
  await openAssistant(page);
  await expect(page.getByRole("heading", { name: "Key points" })).toBeVisible();
  await page.reload(); // a full server render of the detail page (streamed)
  await expect(main(page).getByText(transcripts.biology[2])).toBeVisible();
  await chooseFromAccountMenu(page, "Settings");
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await page.goto("/this-page-does-not-exist");
  await expect(page.getByText("Oops! Page not found")).toBeVisible();

  expect(violations).toEqual([]);
});
