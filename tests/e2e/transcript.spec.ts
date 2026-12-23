import { expect, test, type Page } from "@playwright/test";
import { login } from "./support/app";
import { arrange, main } from "./support/arrange";
import { ids } from "./support/data";
import { adminClient } from "./support/recording";

/** The saved transcript: each paragraph under the time it was spoken. */

const times = (page: Page) => main(page).locator("time");

/** A saved recording of nina's with these chunks. */
async function lecture(chunks: [startTime: number, text: string][]) {
  const data = await arrange(ids.nina.folder);
  const id = await data.recording(data.named("Timed lecture"), ids.nina.folder, { status: "ready" });
  if (chunks.length) {
    await adminClient()
      .from("chunks")
      .insert(chunks.map(([start_time, transcript], chunk_index) => ({ recording_id: id, chunk_index, transcript, start_time, end_time: start_time + 5 })))
      .throwOnError();
  }
  return `/r/${id}`;
}

test("shows when each paragraph was said, also past an hour and at 390 px", async ({ page }) => {
  const path = await lecture([
    [4, "Welcome everyone."],
    [12, "Today is about cells."],
    [754, "Now the membrane. ".repeat(40).trim()],
    [3_725, "Any questions?"],
  ]);
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "nina");
  await page.goto(path);

  await expect(times(page)).toHaveText(["0:04", "12:34", "62:05"]);
  await expect(main(page).getByText("Welcome everyone. Today is about cells.", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  // Copying the text leaves the times out.
  const copied = await times(page).first().evaluate((el) => {
    const selection = window.getSelection()!;
    selection.selectAllChildren(el.parentElement!.parentElement!);
    return selection.toString();
  });
  expect(copied).toContain("Any questions?");
  expect(copied).not.toContain("12:34");
});

test("says when a saved recording has no transcript", async ({ page }) => {
  const path = await lecture([]);
  await login(page, "nina");
  await page.goto(path);

  await expect(main(page).getByText("No transcript available yet...")).toBeVisible();
  await expect(times(page)).toHaveCount(0);
});
