import { expect, test, type Page } from "@playwright/test";
import { login, say } from "./support/app";
import { adminClient, startRecording } from "./support/recording";

/** The transcript while recording: paragraphs, interim words and following the newest text. */

const transcript = (page: Page) => page.getByRole("region", { name: "Transcript" });
const fromBottom = (page: Page) => transcript(page).evaluate((el) => Math.round(el.scrollHeight - el.scrollTop - el.clientHeight));
const scrollTop = (page: Page) => transcript(page).evaluate((el) => el.scrollTop);
const long = (word: string) => `${word} `.repeat(300).trim();

test("the view follows new text until the user scrolls up, at 390 px and by keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "uma");
  await startRecording(page, "Following");

  await say(page, long("first"));
  await say(page, "maybe this", false);
  const interim = transcript(page).getByText("maybe this", { exact: true });
  await expect(interim).toBeInViewport();
  const colour = (el: Element) => getComputedStyle(el).color;
  expect(await interim.evaluate(colour)).not.toBe(await transcript(page).getByRole("paragraph").evaluate(colour));
  await expect.poll(() => fromBottom(page)).toBeLessThanOrEqual(1);
  expect(await scrollTop(page)).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  await transcript(page).focus();
  await page.keyboard.press("Home");
  await expect.poll(() => scrollTop(page)).toBe(0);
  await say(page, long("second"));
  await expect(transcript(page)).toContainText("second");
  expect(await scrollTop(page)).toBe(0);

  await page.keyboard.press("End");
  await expect.poll(() => fromBottom(page)).toBeLessThanOrEqual(1);
  await say(page, long("third"));
  await expect(transcript(page)).toContainText("third");
  await expect.poll(() => fromBottom(page)).toBeLessThanOrEqual(1);
});

test("a resumed recording keeps its paragraphs and opens at the newest text", async ({ page }) => {
  await login(page, "remy");
  const title = await startRecording(page, "Resumed paragraphs");
  // This browser may resume it at once only when its heartbeat has been noted here.
  await page.waitForFunction(() => Object.keys(localStorage).some((k) => k.startsWith("crab:recording-activity:")));

  // Left unfinished, with text spoken far enough apart to make two paragraphs.
  const admin = adminClient();
  const { data } = await admin.from("recordings").select("id").eq("title", title).single().throwOnError();
  await admin
    .from("chunks")
    .insert([
      { recording_id: data!.id, chunk_index: 0, transcript: long("earlier"), start_time: 0, end_time: 5 },
      { recording_id: data!.id, chunk_index: 1, transcript: "the latest point", start_time: 40, end_time: 45 },
    ])
    .throwOnError();
  page.on("dialog", (dialog) => void dialog.accept()); // the leave warning
  await page.reload();
  const entry = page.getByRole("list", { name: "Unfinished recordings" }).getByRole("listitem").filter({ hasText: title });
  await entry.getByRole("button", { name: "Resume" }).click();

  const paragraphs = transcript(page).getByRole("paragraph");
  await expect(paragraphs).toHaveCount(2);
  await expect(paragraphs.last()).toBeInViewport();
  await expect.poll(() => fromBottom(page)).toBeLessThanOrEqual(1);
});
