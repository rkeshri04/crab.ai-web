import { expect, test, type Page } from "@playwright/test";
import { login, openFolder, say } from "./support/app";
import { arrange, main } from "./support/arrange";
import { FIXED_NOW, ids } from "./support/data";
import { adminClient, startRecording, stopAndSave } from "./support/recording";

/** Marked moments: one button while recording, then found again on the saved page. */

const markButton = (page: Page) => page.getByRole("button", { name: "Mark this moment" });
const list = (page: Page) => main(page).getByRole("list", { name: "Marked moments" });
const goTo = (page: Page, time: string) => main(page).getByRole("button", { name: `Go to mark at ${time}` });
const removeButton = (page: Page, time: string) => main(page).getByRole("button", { name: `Remove mark at ${time}` });

/** The page's clock is frozen, so the recording's is moved on by hand. */
const at = (page: Page, seconds: number) => page.clock.setFixedTime(new Date(new Date(FIXED_NOW).getTime() + seconds * 1000));

async function storedMarks(recordingId: string) {
  const { data } = await adminClient().from("recording_marks").select("at_seconds").eq("recording_id", recordingId).order("at_seconds").throwOnError();
  return data!.map((row) => row.at_seconds);
}

/** A saved recording of nina's with these paragraphs and marks. */
async function marked(chunks: [startTime: number, text: string][], marks: number[]) {
  const data = await arrange(ids.nina.folder);
  const id = await data.recording(data.named("Marked lecture"), ids.nina.folder, { status: "ready" });
  const admin = adminClient();
  if (chunks.length) {
    await admin
      .from("chunks")
      .insert(chunks.map(([start_time, transcript], chunk_index) => ({ recording_id: id, chunk_index, transcript, start_time, end_time: start_time + 5 })))
      .throwOnError();
  }
  await admin.from("recording_marks").insert(marks.map((at_seconds) => ({ recording_id: id, at_seconds }))).throwOnError();
  return id;
}

const LONG = "The membrane lets some things through. ".repeat(30).trim();
const LECTURE: [number, string][] = [
  [0, LONG],
  [60, LONG],
  [120, "The exam covers this part."],
  [180, LONG],
  [240, LONG],
];

test("marks while recording, also muted and offline, and finds them once saved", async ({ page, context }) => {
  await login(page, "nina");
  await openFolder(page);
  const title = await startRecording(page, "Marks");
  await say(page, "welcome everyone");

  await at(page, 5);
  await markButton(page).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "Marked at 00:05" })).toBeVisible();
  await expect(page.getByText("Marked at 00:05")).toHaveCount(0, { timeout: 8_000 });

  await page.getByRole("button", { name: "Mute microphone" }).click();
  await at(page, 12);
  await markButton(page).click();
  await expect(page.getByText("Marked at 00:12")).toBeVisible();

  await context.setOffline(true);
  await at(page, 20);
  await markButton(page).click();
  await expect(page.getByText("Marked at 00:20")).toBeVisible();
  await context.setOffline(false);

  await stopAndSave(page, ids.nina.folder);
  const { data } = await adminClient().from("recordings").select("id").eq("title", title).single().throwOnError();
  await expect.poll(() => storedMarks(data!.id)).toEqual([5, 12, 20]);

  await page.goto(`/r/${data!.id}`);
  await expect(list(page).getByRole("listitem")).toHaveText(["0:05", "0:12", "0:20"]);
});

test("jumps to a mark and removes marks by keyboard, at 390 px", async ({ page }) => {
  const id = await marked(LECTURE, [125, 130, 250]);
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "nina");
  await page.goto(`/r/${id}`);

  const paragraph = main(page).getByRole("group", { name: /^2:00 Marked at 2:05/ });
  await expect(paragraph).not.toBeInViewport();
  await goTo(page, "2:05").focus();
  await page.keyboard.press("Enter");
  await expect(paragraph).toBeFocused();
  await expect(paragraph).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  await removeButton(page, "2:05").focus();
  await page.keyboard.press("Enter");
  await expect(goTo(page, "2:05")).toHaveCount(0);
  await expect(goTo(page, "2:10")).toBeFocused();
  await expect.poll(() => storedMarks(id)).toEqual([130, 250]);

  // The last one in the list hands focus to the transcript.
  await removeButton(page, "4:10").click();
  await expect(main(page).getByRole("group", { name: "Transcript text" })).toBeFocused();
  await expect.poll(() => storedMarks(id)).toEqual([130]);
});

test("a removed mark stays gone after leaving and coming Back", async ({ page }) => {
  const id = await marked(LECTURE, [125, 250]);
  await login(page, "nina");
  await page.goto(`/r/${id}`);
  await expect(goTo(page, "2:05")).toBeVisible();

  await removeButton(page, "2:05").click();
  await expect.poll(() => storedMarks(id)).toEqual([250]);
  await page.getByRole("complementary").getByRole("link", { name: "Home" }).click();
  await expect(page).toHaveURL("/");
  await page.goBack();

  await expect(goTo(page, "4:10")).toBeVisible();
  await expect(goTo(page, "2:05")).toHaveCount(0);
});

test("brings a mark back and says why when it can't be removed", async ({ page }) => {
  const id = await marked(LECTURE, [125]);
  await login(page, "nina");
  await page.goto(`/r/${id}`);
  await page.route(`**/r/${id}`, (route) => ("next-action" in route.request().headers() ? route.abort() : route.fallback()));

  await removeButton(page, "2:05").click();

  await expect(main(page).getByRole("alert")).toHaveText("Couldn't remove the mark. Try again.");
  await expect(goTo(page, "2:05")).toBeVisible();
  expect(await storedMarks(id)).toEqual([125]);
});

test("lists the marks of a recording without text", async ({ page }) => {
  const id = await marked([], [42]);
  await login(page, "nina");
  await page.goto(`/r/${id}`);

  await expect(list(page).getByRole("listitem")).toHaveText(["0:42"]);
  await expect(goTo(page, "0:42")).toHaveCount(0);
  await removeButton(page, "0:42").click();
  await expect(list(page)).toHaveCount(0);
  await expect(main(page).getByText("No transcript available yet...")).toBeVisible();
});
