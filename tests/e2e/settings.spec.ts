import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { login, say } from "./support/app";
import { ids, users } from "./support/data";
import { adminClient, stopAndSave } from "./support/recording";

// One user, whose setting every test changes.
test.describe.configure({ mode: "serial" });

test.beforeEach(async () => {
  const admin = adminClient();
  const { data } = await admin.from("folders").select("user_id").eq("id", ids.seth.folder).single().throwOnError();
  await admin.from("profiles").update({ default_language: "en", full_name: users.seth.fullName }).eq("id", data!.user_id).throwOnError();
});

const defaultLanguage = (page: Page) => page.getByRole("combobox", { name: "Default language" });
/** The line under the setting that says how saving went. */
const saveStatus = (page: Page) => page.getByRole("region", { name: "Recording" }).getByRole("status");

test("the default language is kept in the account and preselected for new recordings", async ({ page }) => {
  await login(page, "seth");
  await page.goto("/settings");
  await expect(defaultLanguage(page)).toHaveText("English");
  await defaultLanguage(page).click();
  await page.getByRole("option", { name: "Japanese" }).click();
  await expect(saveStatus(page)).toHaveText("Saved");
  await page.reload();
  await expect(defaultLanguage(page)).toHaveText("Japanese");

  await page.goto(`/f/${ids.seth.folder}`);
  const newRecording = page.getByRole("button", { name: "New Recording" });
  const dialog = page.getByRole("dialog", { name: "New Recording" });
  const language = (name: string) => dialog.getByRole("button", { name, pressed: true });
  await newRecording.click();
  await expect(language("Japanese")).toBeVisible();

  // Another choice is for one recording only, and closing the dialog drops it.
  await dialog.getByRole("button", { name: "French" }).click();
  await expect(language("French")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await newRecording.click();
  await expect(language("Japanese")).toBeVisible();

  const title = `Default language ${Date.now()}`;
  await dialog.getByLabel("Recording Title").fill(title);
  await dialog.getByRole("button", { name: "Start Transcribing" }).click();
  await expect(page.getByText("Language: Japanese")).toBeVisible();
  await say(page, "こんにちは");
  await stopAndSave(page, ids.seth.folder);
  const { data } = await adminClient().from("recordings").select("language").eq("title", title).single().throwOnError();
  expect(data!.language).toBe("ja");

  const card = page.getByRole("main").locator(".cursor-pointer", { hasText: title });
  await card.click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await expect(page.getByRole("main").getByText("Japanese", { exact: true })).toBeVisible();
});

test("a choice that couldn't be saved is taken back, and says why", async ({ page }) => {
  await login(page, "seth");
  await page.goto("/settings");
  await page.route("**/settings", (route) => (route.request().method() === "POST" ? route.abort() : route.fallback()));
  await defaultLanguage(page).click();
  await page.getByRole("option", { name: "German" }).click();
  await expect(page.getByRole("region", { name: "Recording" }).getByRole("alert")).toHaveText(
    "Couldn't reach the server. Check your connection.",
  );
  await expect(defaultLanguage(page)).toHaveText("English");
});

test("the default language is chosen by keyboard on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "seth");
  await page.goto("/settings");
  const select = defaultLanguage(page);
  await select.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("option", { name: "English" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("option", { name: "Spanish" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(saveStatus(page)).toHaveText("Saved");
  await expect(select).toHaveText("Spanish");
  await expect(select).toBeFocused();
  await expect(select).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

const displayName = (page: Page) => page.getByRole("textbox", { name: "Display name" });
const nameRow = (page: Page) => page.getByRole("group", { name: "Display name" });
const nameStatus = (page: Page) => nameRow(page).getByRole("status");
const accountMenu = (page: Page, name: string) => page.getByRole("button", { name: `Account: ${name}` });

test("a display name is kept in the account and shown across the app", async ({ page }) => {
  await login(page, "seth");
  await page.goto("/settings");
  await expect(displayName(page)).toHaveValue(users.seth.fullName);

  await displayName(page).fill("  Ada Lovelace  ");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(nameStatus(page)).toHaveText("Saved");
  await expect(displayName(page)).toHaveValue("Ada Lovelace");
  // The sidebar follows without a reload, and so does the greeting.
  await expect(accountMenu(page, "Ada Lovelace")).toContainText("AL");
  await page.getByRole("complementary").getByRole("link", { name: "Home", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Good morning, Ada" })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { name: "Good morning, Ada" })).toBeVisible();

  // Cleared, it goes back to the name from sign-in.
  await page.goto("/settings");
  await expect(displayName(page)).toHaveValue("Ada Lovelace");
  await displayName(page).fill("");
  await displayName(page).press("Enter");
  await expect(nameStatus(page)).toHaveText("Saved");
  await expect(displayName(page)).toHaveValue(users.seth.fullName);
  await page.reload();
  await expect(accountMenu(page, users.seth.fullName)).toBeVisible();
});

test("a name that couldn't be saved stays in the field, and says why", async ({ page }) => {
  await login(page, "seth");
  await page.goto("/settings");
  await page.route("**/settings", (route) => (route.request().method() === "POST" ? route.abort() : route.fallback()));
  await displayName(page).fill("Ada");
  await displayName(page).press("Enter");
  await expect(nameRow(page).getByRole("alert")).toHaveText(
    "Couldn't reach the server. Check your connection.",
  );
  await expect(displayName(page)).toHaveValue("Ada");
  await expect(accountMenu(page, users.seth.fullName)).toBeVisible();
});

test("the display name is saved by keyboard on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "seth");
  await page.goto("/settings");
  await displayName(page).fill("A".repeat(100));
  await page.keyboard.press("Tab");
  const save = page.getByRole("button", { name: "Save", exact: true });
  await expect(save).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(nameStatus(page)).toHaveText("Saved");
  await expect(save).toBeFocused();
  await expect(save).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

const exportLink = (page: Page) => page.getByRole("region", { name: "Your data" }).getByRole("link", { name: "Export" });

/** Presses Export and reads the file the browser saved. */
async function download(page: Page, press: () => Promise<void>) {
  const [file] = await Promise.all([page.waitForEvent("download"), press()]);
  return { name: file.suggestedFilename(), text: await readFile(await file.path(), "utf8") };
}

test("the export holds the user's recordings outside Trash, and nobody else's", async ({ page }) => {
  await login(page, "xena");
  await page.goto("/settings");
  // The link carries the browser's time zone once the page has hydrated.
  await expect(exportLink(page)).toHaveAttribute("href", "/api/export?timeZone=America%2FNew_York");
  const { name, text } = await download(page, () => exportLink(page).click());

  expect(name).toMatch(/^crab-ai-export-\d{4}-\d{2}-\d{2}\.md$/);
  expect(text).toContain("2 recordings.");
  // In no folder comes first; a "#" typed into a title stays part of it.
  expect(text.match(/^## .*$/gm)).toEqual(["## 日本語の授業", "## # Cells"]);
  expect(text).toContain("- Folder: Home / School / Biology\n");
  expect(text).toMatch(/- Recorded: January 12, 2026 at 2:30\sPM\n/);
  expect(text).toContain("- Language: Japanese\n");
  expect(text).toContain("### Summary\n\n#### Key points\n- Cells divide\n");
  expect(text).toContain("### Transcript\n\nCells are the unit of life.\n");
  expect(text).toContain("こんにちは。");
  expect(text).not.toContain("Thrown away");
  expect(text).not.toContain("Never exported");
  expect(text).not.toContain("Intro to Biology");
});

test("the export is downloaded by keyboard on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "xena");
  await page.goto("/settings");
  await exportLink(page).focus();
  const { text } = await download(page, () => page.keyboard.press("Enter"));
  expect(text).toContain("# Crab.ai export");
  await expect(exportLink(page)).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("an export says it is being prepared and ignores clicks meanwhile", async ({ page }) => {
  await login(page, "xena");
  await page.goto("/settings");
  await expect(exportLink(page)).toHaveAttribute("href", /timeZone=/);
  let downloads = 0;
  page.on("download", () => downloads++);
  const data = page.getByRole("region", { name: "Your data" });
  const notice = "Preparing your export. It will appear in your downloads.";

  await download(page, () => exportLink(page).click());
  await expect(data.getByRole("status")).toHaveText(notice);
  await expect(exportLink(page)).toBeDisabled();
  // Forced, as Playwright waits for a link marked disabled to be enabled.
  await exportLink(page).click({ force: true });

  // The delete dialog's link shares the pause.
  await data.getByRole("button", { name: "Delete account" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete account" });
  const dialogLink = dialog.getByRole("link", { name: "Export your transcripts and summaries" });
  await expect(dialog.getByRole("status")).toHaveText(notice);
  await dialogLink.click({ force: true });

  // Once it is over, the link works again.
  await expect(dialog.getByRole("status")).toBeEmpty();
  expect(downloads).toBe(1);
  await download(page, () => dialogLink.click());
  await expect(dialog.getByRole("status")).toHaveText(notice);
});

test("nobody signed out can export", async ({ request }) => {
  const response = await request.get("/api/export");
  expect(response.status()).toBe(401);
});

test("the terms and the privacy policy are linked, and fit a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "seth");
  await page.goto("/settings");
  const data = page.getByRole("region", { name: "Your data" });
  await expect(data.getByRole("link", { name: "Terms of Service" })).toHaveAttribute("href", "/terms");
  const privacy = data.getByRole("link", { name: "Privacy Policy" });
  await privacy.focus();
  await expect(privacy).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  const [tab] = await Promise.all([page.waitForEvent("popup"), page.keyboard.press("Enter")]);
  await expect(tab).toHaveURL(/\/privacy$/);
  await expect(page).toHaveURL(/\/settings$/);
});
