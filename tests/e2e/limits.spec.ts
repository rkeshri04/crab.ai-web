import { expect, test } from "@playwright/test";
import { accountButton, chooseFromAccountMenu, login, openFolder } from "./support/app";
import { ids } from "./support/data";
import { AI_STUB_PORT } from "./support/env";
import { openAssistant } from "./support/layout";
import { adminClient } from "./support/recording";

/** What a user with the day's limits used up sees. The database tests cover the limits themselves. */

const USED = { recordings: 10, chat_answers: 50, recording_answers: 50, summaries: 20, planner_scans: 30 };

let userId: string;

test.beforeAll(async () => {
  const admin = adminClient();
  const { data } = await admin.from("recordings").select("user_id").eq("id", ids.lena.recording).single().throwOnError();
  userId = data!.user_id;
  // The database counts by its own clock, in UTC.
  const day = new Date().toISOString().slice(0, 10);
  await admin
    .from("usage")
    .upsert(Object.entries(USED).map(([metric, count]) => ({ user_id: userId, day, metric, count })))
    .throwOnError();
});

/** Read without configuring the stub, which would clear what other specs are watching. */
async function reachedTheAi() {
  const urls = [`http://127.0.0.1:${AI_STUB_PORT}/__stub/requests`, `http://127.0.0.1:${AI_STUB_PORT}/__stub/chat/requests`];
  const logs = await Promise.all(urls.map(async (url) => (await (await fetch(url)).json()) as { userId: string }[]));
  return logs.flat().filter((request) => request.userId === userId);
}

test("the Usage dialog shows the plan with what is used and left, also on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "lena");
  await page.getByRole("button", { name: "Open menu" }).click();
  await chooseFromAccountMenu(page, "Usage");
  await expect(page.getByRole("dialog", { name: "Menu" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Free plan" })).toBeVisible();

  // The test browser is in New York.
  await expect(page.getByText(/Daily limits reset at [78]:00 PM your time/)).toBeVisible();

  const usage = page.getByRole("list", { name: "Usage" });
  await expect(usage.getByRole("listitem").filter({ hasText: "New recordings" })).toContainText("10 of 10 used · 0 left");
  await expect(usage.getByRole("listitem").filter({ hasText: "Chat answers" })).toContainText("50 of 50 used · 0 left");
  await expect(usage.getByRole("listitem").filter({ hasText: "Summaries" })).toContainText("20 of 20 used · 0 left");
  await expect(usage.getByRole("listitem").filter({ hasText: "Lectures checked for the Planner" })).toContainText("30 of 30 used · 0 left");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("closing the Usage dialog returns to the account button", async ({ page }) => {
  await login(page, "lena");
  await chooseFromAccountMenu(page, "Usage");
  const dialog = page.getByRole("dialog", { name: "Usage" });
  await expect(dialog.getByRole("list", { name: "Usage" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(accountButton(page)).toBeFocused();
});

test("a used-up limit is explained and nothing reaches the AI", async ({ page }) => {
  await login(page, "lena");

  await page.goto(`/r/${ids.lena.recording}`);
  await openAssistant(page);
  await page.getByRole("button", { name: "Summarize" }).click();
  await expect(page.getByText(/You've used all of today's summaries\. The limit resets in \d+ /)).toBeVisible();

  await page.getByPlaceholder("Ask about this...").fill("What produces ATP?");
  await page.getByPlaceholder("Ask about this...").press("Enter");
  await expect(page.getByText("You've used all of today's questions about recordings.")).toBeVisible();

  await page.goto("/chat");
  const composer = page.getByRole("textbox", { name: "Message" });
  await composer.fill("What did I learn?");
  await composer.press("Enter");
  await expect(page.getByText(/You've used all of today's answers\. The limit resets in \d+ /)).toBeVisible();

  expect(await reachedTheAi()).toEqual([]);
});

test("a new recording is refused in its dialog", async ({ page }) => {
  await login(page, "lena");
  await openFolder(page);
  await page.getByRole("button", { name: "New Recording" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Recording Title").fill("One too many");
  await dialog.getByRole("button", { name: "Start Transcribing" }).click();
  await expect(dialog.getByText(/You've started all of today's recordings\. The limit resets in \d+ /)).toBeVisible();
  await expect(page).toHaveURL(`/f/${ids.lena.folder}`);
});
