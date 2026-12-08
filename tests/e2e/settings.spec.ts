import { expect, test, type Page } from "@playwright/test";
import { login, say } from "./support/app";
import { ids } from "./support/data";
import { adminClient, stopAndSave } from "./support/recording";

// One user, whose setting every test changes.
test.describe.configure({ mode: "serial" });

test.beforeEach(async () => {
  const admin = adminClient();
  const { data } = await admin.from("folders").select("user_id").eq("id", ids.seth.folder).single().throwOnError();
  await admin.from("profiles").update({ default_language: "en" }).eq("id", data!.user_id).throwOnError();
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
