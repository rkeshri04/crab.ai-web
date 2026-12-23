import { expect, test, type Page } from "@playwright/test";
import { login } from "./support/app";
import { arrange, main } from "./support/arrange";
import { ids } from "./support/data";

/** Going to a moment of a recording: from a saved answer's times, and from an address with "?t=". */

const LONG = "The membrane lets some things through. ".repeat(30).trim();
const LECTURE: [number, string][] = [
  [0, LONG],
  [60, LONG],
  [120, "Osmosis moves water."],
  [180, LONG],
  [240, LONG],
];

/** A five-minute lecture of nina's, with an answer that cites these times. */
async function answered(answer: string, lecture = LECTURE) {
  const data = await arrange(ids.nina.folder);
  const id = await data.recording(data.named("Timed lecture"), ids.nina.folder, { duration: 300 });
  if (lecture.length) await data.paragraphs(id, lecture);
  await data.conversation(id, ["How does water move?", answer]);
  return id;
}

const tab = (page: Page, name: string) => main(page).getByRole("tab", { name });
const timeLinks = (page: Page) => main(page).getByRole("button", { name: /^Go to \d/ });
const paragraph = (page: Page, time: string) => main(page).getByRole("group", { name: time, exact: true });

test("goes from the Assistant tab to the paragraph being spoken, by keyboard, at 390 px", async ({ page }) => {
  // 2:30 is within the paragraph that starts at 2:00.
  const id = await answered("By osmosis [2:30], not by magic [5:01].");
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "nina");
  await page.goto(`/r/${id}`);
  await tab(page, "Assistant").click();

  await expect(main(page).getByText("not by magic [5:01].")).toBeVisible();
  await expect(timeLinks(page)).toHaveText(["2:30"]);
  await timeLinks(page).focus();
  await page.keyboard.press("Enter");

  await expect(tab(page, "Transcript")).toHaveAttribute("aria-selected", "true");
  await expect(paragraph(page, "2:00")).toBeFocused();
  await expect(paragraph(page, "2:00")).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  // Again, after scrolling away and back to the answer.
  await tab(page, "Assistant").click();
  await timeLinks(page).click();
  await expect(paragraph(page, "2:00")).toBeFocused();
});

test("opens at the moment in the address", async ({ page }) => {
  const id = await answered("Yes.");
  await login(page, "nina");
  await page.goto(`/r/${id}?t=130`);
  await expect(paragraph(page, "2:00")).toBeFocused();
  await expect(paragraph(page, "2:00")).toBeInViewport();
});

for (const t of ["12:34", "-5", "9999"]) {
  test(`ignores ?t=${t}`, async ({ page }) => {
    const id = await answered("Yes.");
    await login(page, "nina");
    await page.goto(`/r/${id}?t=${t}`);
    await expect(paragraph(page, "0:00")).toBeInViewport();
    await expect(paragraph(page, "4:00")).not.toBeInViewport();
    await expect(main(page).locator("[role=group]:focus")).toHaveCount(0);
  });
}

test("times are plain text when there is no transcript to go to", async ({ page }) => {
  const id = await answered("By osmosis [2:00].", []);
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "nina");
  await page.goto(`/r/${id}`);
  await tab(page, "Assistant").click();
  await expect(main(page).getByText("By osmosis [2:00].")).toBeVisible();
  await expect(timeLinks(page)).toHaveCount(0);
});
