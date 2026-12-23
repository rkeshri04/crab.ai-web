import { expect, test, type Page } from "@playwright/test";
import { login } from "./support/app";
import { arrange, main } from "./support/arrange";
import { ids } from "./support/data";
import { openAssistant } from "./support/layout";
import { adminClient } from "./support/recording";

/** A narrow page shows the transcript and the assistant as two tabs. */
test.use({ viewport: { width: 390, height: 844 } });

const tab = (page: Page, name: string | RegExp) => main(page).getByRole("tab", { name });
const textBox = (page: Page) => main(page).getByRole("textbox", { name: "Ask about this transcript" });
const transcript = (page: Page) => main(page).locator(".whitespace-pre-line");
const conversation = (page: Page) => page.locator("[data-assistant-scroll]");
const scrollTop = (page: Page) => transcript(page).evaluate((el) => el.parentElement!.scrollTop);
const fromBottom = (page: Page) => conversation(page).evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);

/** Opens a long lecture that already has a long conversation. */
async function openLongRecording(page: Page) {
  const data = await arrange(ids.nina.folder);
  const id = await data.recording(data.named("Tabbed lecture"), ids.nina.folder);
  await data.transcript(id, "The lecture goes on. ".repeat(400));
  const admin = adminClient();
  const { data: row } = await admin.from("recordings").select("user_id").eq("id", id).single().throwOnError();
  const messages = Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", message: `Saved message ${i + 1}` }));
  await admin.from("ai_conversations").insert({ recording_id: id, user_id: row!.user_id, messages }).throwOnError();

  await login(page, "nina");
  await page.goto(`/r/${id}`);
  await expect(transcript(page)).toContainText("The lecture goes on.");
}

test("opens on the transcript, with both tabs in view and only the transcript scrolling", async ({ page }) => {
  await openLongRecording(page);
  await expect(tab(page, "Transcript")).toHaveAttribute("aria-selected", "true");
  await expect(tab(page, "Transcript")).toBeInViewport({ ratio: 1 });
  await expect(tab(page, "Assistant")).toBeInViewport({ ratio: 1 });
  await expect(textBox(page)).toBeHidden();
  await expect(main(page).getByRole("heading", { name: "AI Assistant" })).toBeHidden();

  const overflow = () => page.getByRole("main").evaluate((el) => [el.scrollHeight - el.clientHeight, el.scrollWidth - el.clientWidth]);
  expect(await overflow()).toEqual([0, 0]);
  expect(await transcript(page).evaluate((el) => el.parentElement!.scrollHeight > el.parentElement!.clientHeight)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  await tab(page, "Assistant").click();
  await expect(textBox(page)).toBeInViewport({ ratio: 1 });
  await expect(main(page).getByRole("button", { name: "Clean Text" })).toBeInViewport({ ratio: 1 });
  await expect(transcript(page)).toBeHidden();
  // A saved conversation opens at its end.
  await expect.poll(() => fromBottom(page)).toBeLessThan(2);
  expect(await overflow()).toEqual([0, 0]);
});

test("switching keeps the draft and both scroll positions", async ({ page }) => {
  await openLongRecording(page);
  await transcript(page).evaluate((el) => (el.parentElement!.scrollTop = 500));
  await tab(page, "Assistant").click();
  await textBox(page).fill("Half a question");
  await conversation(page).evaluate((el) => el.scrollTo({ top: 100, behavior: "instant" }));

  await tab(page, "Transcript").click();
  expect(await scrollTop(page)).toBe(500);
  await tab(page, "Assistant").click();
  await expect(textBox(page)).toHaveValue("Half a question");
  expect(await conversation(page).evaluate((el) => el.scrollTop)).toBe(100);
});

test("the Assistant tab shows, behind the transcript, that an answer is being written, then that it is there", async ({ page }) => {
  await openLongRecording(page);
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  // Answered in the browser, so the AI stub other specs configure isn't involved.
  await page.route("**/api/ai/chat", async (route) => {
    await released;
    await route.fulfill({ contentType: "text/plain", body: "The stubbed answer." });
  });

  await tab(page, "Assistant").click();
  await textBox(page).fill("Why do cells divide?");
  await textBox(page).press("Enter");
  await expect(main(page).getByText("AI is thinking...")).toBeVisible();
  // The conversation itself says so while it is shown.
  await expect(tab(page, /Assistant/).locator("[data-thinking]")).toHaveCount(0);
  await tab(page, "Transcript").click();
  await expect(tab(page, /Assistant.*thinking/).locator("[data-thinking]")).toBeVisible();
  await expect(page.locator("[data-unread]")).toHaveCount(0);

  release();
  await expect(tab(page, /Assistant/).locator("[data-unread]")).toBeVisible();
  await expect(tab(page, /Assistant/).locator("[data-thinking]")).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "New answer from the assistant" })).toHaveCount(1);

  await tab(page, /Assistant.*new answer/).click();
  await expect(main(page).getByText("The stubbed answer.")).toBeVisible();
  await expect(page.locator("[data-unread]")).toHaveCount(0);
});

test("the tabs work from the keyboard", async ({ page }) => {
  await openLongRecording(page);
  await tab(page, "Transcript").focus();
  await page.keyboard.press("ArrowRight");
  await expect(tab(page, "Assistant")).toBeFocused();
  await expect(textBox(page)).toBeVisible();
  await page.keyboard.press("Home");
  await expect(tab(page, "Transcript")).toBeFocused();
  await expect(textBox(page)).toBeHidden();
  // One tab stop: the next one leaves the pair.
  await page.keyboard.press("Tab");
  await expect(tab(page, "Assistant")).not.toBeFocused();
});

test("side by side there are no tabs, and resizing keeps the draft", async ({ page }) => {
  await openLongRecording(page);
  await tab(page, "Assistant").click();
  await textBox(page).fill("Kept across widths");

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(main(page).getByRole("tab")).toHaveCount(0);
  await expect(transcript(page)).toBeVisible();
  await openAssistant(page);
  await expect(textBox(page)).toHaveValue("Kept across widths");
});
