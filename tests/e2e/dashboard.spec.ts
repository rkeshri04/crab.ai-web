import { expect, test } from "@playwright/test";
import { login } from "./support/app";
import { ids, transcripts } from "./support/data";

const main = (page: import("@playwright/test").Page) => page.getByRole("main");

test("first folder is auto-selected and filters the recordings", async ({ page }) => {
  await login(page, "alice");
  await expect(main(page).getByText("Intro to Biology")).toBeVisible();
  await expect(main(page).getByText("Cell Structure")).toBeVisible();
  await expect(main(page).getByText("Ethics Seminar")).toHaveCount(0);

  await main(page).getByText("Seminars", { exact: true }).click();
  await expect(main(page).getByText("Ethics Seminar")).toBeVisible();
  await expect(main(page).getByText("Intro to Biology")).toHaveCount(0);
});

test("recording card shows preview, date, duration and status", async ({ page }) => {
  await login(page, "alice");
  const card = main(page).locator(".cursor-pointer", { hasText: "Intro to Biology" });
  await expect(card).toContainText(transcripts.biology[0].slice(0, 60));
  await expect(card).toContainText("01/12/2026");
  await expect(card).toContainText("12:34"); // 754 s
  await expect(card).toContainText("ready");
});

test("no folders: New Recording is disabled and an alert explains why", async ({ page }) => {
  await login(page, "erin");
  await expect(page.getByText("Create a folder first")).toBeVisible();
  await expect(page.getByRole("button", { name: "New Recording" })).toBeDisabled();
});

test("creating a folder adds it to the grid and the sidebar", async ({ page }) => {
  await login(page, "mia");
  await expect(page.getByRole("button", { name: "New Recording" })).toBeDisabled();

  const name = `Folder ${Date.now()}`;
  await page.getByRole("button", { name: "New Folder" }).click();
  await page.getByPlaceholder("Folder name").fill(name);
  await page.getByRole("button", { name: "Create", exact: true }).click();

  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(main(page).getByText(name)).toBeVisible();
  await expect(page.getByRole("complementary").getByText(name)).toBeVisible();
  // Current behavior: a newly created folder is not auto-selected (only the
  // initial load selects the first folder), so the user must click it first.
  await expect(page.getByRole("button", { name: "New Recording" })).toBeDisabled();
  await main(page).getByText(name).click();
  await expect(page.getByRole("button", { name: "New Recording" })).toBeEnabled();
});

test("sidebar: sections collapse, and items navigate", async ({ page }) => {
  await login(page, "alice");
  const sidebar = page.getByRole("complementary");

  // Folder collapse hides its recordings
  await expect(sidebar.getByRole("button", { name: "Intro to Biology" })).toBeVisible();
  await sidebar.getByRole("button", { name: "Lectures" }).click();
  await expect(sidebar.getByRole("button", { name: "Intro to Biology" })).toHaveCount(0);
  await sidebar.getByRole("button", { name: "Lectures" }).click();

  // "Recordings" header collapses all folders
  await sidebar.getByRole("button", { name: "Recordings", exact: true }).click();
  await expect(sidebar.getByRole("button", { name: "Lectures" })).toHaveCount(0);
  await sidebar.getByRole("button", { name: "Recordings", exact: true }).click();

  // Navigate to a recording, settings, and back to the dashboard
  await sidebar.getByRole("button", { name: "Ethics Seminar" }).click();
  await expect(page).toHaveURL(/\/r\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Ethics Seminar" })).toBeVisible();
  await expect(page.getByText(transcripts.ethics[0])).toBeVisible();

  await sidebar.getByRole("button", { name: "Settings" }).click();
  await expect(page).toHaveURL("/settings");
  await expect(page.getByText("Settings page coming soon...")).toBeVisible();

  await sidebar.getByRole("button", { name: "Dashboard" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { name: "Good morning, Alice" })).toBeVisible();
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
  const title = `Draft ${Date.now()}`;
  await page.getByRole("button", { name: "New Recording" }).click();
  await page.getByLabel("Recording Title").fill(title);
  await page.getByRole("button", { name: "Start Transcribing" }).click();
  await expect(page).toHaveURL("/recording");

  // The row exists (status "recording") and is in the selected folder.
  await page.goto("/");
  const card = page.getByRole("main").locator(".cursor-pointer", { hasText: title });
  await expect(card).toContainText("recording");
  await expect(page.getByRole("complementary").getByRole("button", { name: title })).toBeVisible();
});

test("an unknown or someone else's recording shows the 404 page", async ({ page }) => {
  // The 404 content fills the main area and the sidebar stays, so the user can navigate away.
  await login(page, "alice");
  for (const path of [`/r/${ids.ava.recording}`, "/r/00000000-0000-4000-8000-000000000000", "/r/not-an-id"]) {
    await page.goto(path);
    await expect(main(page).getByText("Oops! Page not found")).toBeVisible();
    await expect(page.getByText("Cell Energy")).toHaveCount(0); // nothing of ava's leaks
  }
  await page.getByRole("complementary").getByRole("button", { name: "Dashboard" }).click();
  await expect(page.getByRole("heading", { name: "Good morning, Alice" })).toBeVisible();
});

test("no Content-Security-Policy violations on the signed-in screens", async ({ page }) => {
  const violations: string[] = [];
  page.on("console", (m) => void (/Content.Security.Policy/i.test(m.text()) && violations.push(m.text())));
  await login(page, "alice");

  await page.getByRole("button", { name: "New Folder" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await main(page).getByText("Intro to Biology").click();
  await expect(page.getByRole("heading", { name: "Key points" })).toBeVisible();
  await page.reload(); // a full server render of the detail page (streamed)
  await expect(main(page).getByText(transcripts.biology[2])).toBeVisible();
  await page.getByRole("complementary").getByRole("button", { name: "Settings" }).click();
  await expect(page.getByText("Settings page coming soon...")).toBeVisible();
  await page.goto("/this-page-does-not-exist");
  await expect(page.getByText("Oops! Page not found")).toBeVisible();

  expect(violations).toEqual([]);
});
