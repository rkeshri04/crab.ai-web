import { expect, test } from "@playwright/test";
import { login, openFolder, say } from "./support/app";

/** Full live-recording flow: start → speak → switch language → stop → saved → viewable. */
test("live recording is transcribed, saved and viewable", async ({ page }) => {
  await login(page, "riley");
  await openFolder(page, "Recordings");

  // Start
  await page.getByRole("button", { name: "New Recording" }).click();
  await page.getByLabel("Recording Title").fill("Live Flow Test");
  await page.getByRole("button", { name: "Start Transcribing" }).click();
  await expect(page).toHaveURL("/recording");
  await expect(page.getByText("RECORDING", { exact: true })).toBeVisible();
  await expect(page.getByText("Live Flow Test")).toBeVisible();
  await expect(page.getByText("Listening...")).toBeVisible();

  // Speak (interim text shows immediately, final text is kept)
  await say(page, "hello", false);
  await expect(page.getByText("hello")).toBeVisible();
  await say(page, "hello world from the lecture hall", true);
  await expect(page.getByText("hello world from the lecture hall")).toBeVisible();

  // Switch language mid-session: previous text is kept, recognition restarts in Spanish
  await page.getByRole("combobox").click();
  await page.getByRole("option", { name: "Spanish" }).click();
  await expect(page.getByText("Language: Spanish")).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __speech: { langs: string[] } }).__speech.langs.at(-1))).toBe("es-ES");
  await say(page, "hola a todos", true);
  await expect(page.getByText("hello world from the lecture hall hola a todos")).toBeVisible();

  // Stop: cancel first, then confirm
  await page.getByRole("button", { name: "Stop & Save" }).click();
  const dialog = page.getByRole("dialog", { name: "Stop recording?" });
  await dialog.getByRole("button", { name: "Continue recording" }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: "Stop & Save" }).click();
  await dialog.getByRole("button", { name: "Stop & Save" }).click();

  // Back on the dashboard with a ready recording
  await expect(page).toHaveURL("/");
  const card = page.getByRole("main").locator(".cursor-pointer", { hasText: "Live Flow Test" });
  await expect(card).toContainText("ready");
  await expect(card).toContainText("hello world from the lecture hall");

  // Both chunks (before and after the language switch) are saved, in order
  await card.click();
  await expect(page.getByRole("heading", { name: "Live Flow Test" })).toBeVisible();
  const transcript = page.locator(".whitespace-pre-line");
  await expect(transcript).toContainText("hola a todos"); // loads asynchronously
  const body = await transcript.innerText();
  expect(body.indexOf("hello world from the lecture hall")).toBeGreaterThanOrEqual(0);
  expect(body.indexOf("hola a todos")).toBeGreaterThan(body.indexOf("hello world from the lecture hall"));
});

test("reloading the live session goes back to the dashboard", async ({ page }) => {
  await login(page, "nina");
  await openFolder(page, "Drafts");
  await page.getByRole("button", { name: "New Recording" }).click();
  await page.getByLabel("Recording Title").fill(`Reload ${Date.now()}`);
  await page.getByRole("button", { name: "Start Transcribing" }).click();
  await expect(page.getByText("Listening...")).toBeVisible();

  await page.reload();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { name: "Good morning, Nina" })).toBeVisible();

  // Opening /recording directly does the same.
  await page.goto("/recording");
  await expect(page).toHaveURL("/");
});
