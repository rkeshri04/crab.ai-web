import { expect, test, type Page } from "@playwright/test";
import { login, say, stubScanAi } from "./support/app";
import { arrange, heading, main, sidebarOf } from "./support/arrange";
import { ids } from "./support/data";
import { adminClient, startRecording, stopAndSave } from "./support/recording";

/**
 * The Planner page. Dates are read on the browser's clock, frozen at Thursday
 * 15 January 2026, and every test names what it makes after itself.
 */

// One at a time: "Check now" takes every unchecked lecture of this file's user.
test.describe.configure({ mode: "default" });

const arrangePia = () => arrange(ids.pia.folder);
const piaId = async () => (await adminClient().from("folders").select("user_id").eq("id", ids.pia.folder).single().throwOnError()).data!.user_id;

/** The day's checks are limited, and limits.spec.ts is where that is tested. */
test.beforeEach(async () => {
  await adminClient().from("usage").delete().eq("user_id", await piaId()).eq("metric", "planner_scans").throwOnError();
});

async function addItem(values: { title: string; due_date?: string; type?: string; folder_id?: string; status?: string }) {
  const row = { user_id: await piaId(), type: "assignment", ...values };
  const { data } = await adminClient().from("planner_items").insert(row).select("id").single().throwOnError();
  return data!.id;
}

const stored = async (title: string) =>
  (await adminClient().from("planner_items").select("status, done_at, due_date, due_time, notes").eq("title", title).maybeSingle().throwOnError()).data;

async function openPlanner(page: Page) {
  await sidebarOf(page).getByRole("button", { name: "Planner", exact: true }).click();
  await expect(page).toHaveURL("/planner");
  await expect(heading(page, "Planner")).toBeVisible();
}

const group = (page: Page, name: string) => main(page).getByRole("list", { name });
const itemButton = (page: Page, title: string) => main(page).getByRole("button", { name: title, exact: true });
const doneBox = (page: Page, title: string) => main(page).getByRole("checkbox", { name: `Done: ${title}` });

test("a saved recording produces suggestions, which are reviewed", async ({ page }) => {
  const data = await arrangePia();
  const [first, second] = [data.named("Read the safety sheet"), data.named("Bring goggles")];
  const words = `please read the safety sheet ${Date.now()}`;
  await stubScanAi({
    items: [
      { type: "prep", title: first, quote: words },
      { type: "prep", title: second, quote: `${words} and bring goggles` },
    ],
  });

  await login(page, "pia");
  await page.goto(`/f/${ids.pia.folder}`);
  await startRecording(page, "Planner lecture");
  await say(page, `${words} and bring goggles`);
  await stopAndSave(page, ids.pia.folder);

  await openPlanner(page);
  // The page looks again by itself while the scan runs; a reload covers a scan not yet started.
  await expect(async () => {
    await page.reload();
    await expect(itemButton(page, first)).toBeVisible({ timeout: 2_000 });
  }).toPass();
  const undated = group(page, "No date").getByRole("listitem").filter({ hasText: first });
  await expect(undated).toContainText("Suggested");
  await expect(undated).toContainText("Prep · Chemistry");

  await main(page).getByRole("button", { name: `Confirm ${first}` }).click();
  await expect(doneBox(page, first)).toBeVisible();
  await expect(itemButton(page, first)).toBeFocused();
  await main(page).getByRole("button", { name: `Dismiss ${second}` }).click();
  await expect(itemButton(page, second)).toHaveCount(0);
  await expect(heading(page, "Planner")).toBeFocused();
  expect([(await stored(first))?.status, (await stored(second))?.status]).toEqual(["confirmed", "dismissed"]);
});

test("an item is added, edited, done and deleted with the keyboard", async ({ page }) => {
  const data = await arrangePia();
  const title = data.named("Essay draft");
  await login(page, "pia");
  await openPlanner(page);

  await main(page).getByRole("button", { name: "Add", exact: true }).press("Enter");
  const add = page.getByRole("dialog", { name: "Add to Planner" });
  await add.getByLabel("Title").fill(title);
  await add.getByLabel("Date").fill("2026-01-16");
  await add.getByLabel("Title").press("Enter");
  await expect(add).toHaveCount(0);
  await expect(group(page, "This week").getByRole("button", { name: title, exact: true })).toBeVisible();

  await itemButton(page, title).press("Enter");
  const panel = page.getByRole("dialog", { name: title });
  await expect(panel.getByRole("button", { name: "Save" })).toBeDisabled();
  await panel.getByLabel("Date").fill("2026-01-20");
  await panel.getByLabel("Time").fill("17:00");
  await panel.getByLabel("Notes").fill("Two pages");
  await panel.getByRole("button", { name: "Save" }).press("Enter");
  await expect(panel).toHaveCount(0);
  await expect(group(page, "Next week").getByRole("button", { name: title, exact: true })).toBeFocused();
  expect(await stored(title)).toMatchObject({ due_date: "2026-01-20", due_time: "17:00:00", notes: "Two pages" });

  await doneBox(page, title).press("Space");
  await main(page).getByText(/^Done \(\d+\)$/).press("Enter");
  await expect(group(page, "Done").getByRole("button", { name: title, exact: true })).toBeVisible();
  expect((await stored(title))?.done_at).not.toBeNull();

  await itemButton(page, title).press("Enter");
  await panel.getByRole("button", { name: "Delete", exact: true }).click();
  await panel.getByRole("button", { name: "Yes, delete" }).click();
  await expect(panel).toHaveCount(0);
  await expect(itemButton(page, title)).toHaveCount(0);
  expect(await stored(title)).toBeNull();
});

test("checking older lectures finds an exam, its hint and a moved date", async ({ page }) => {
  const data = await arrangePia();
  const [course, midterm] = [data.named("Biology"), data.named("Midterm")];
  const courseId = await data.folder(course);
  const stamp = Date.now();
  const lectures = [
    { title: data.named("Lecture one"), day: "12", says: `the midterm is on january twenty third ${stamp} and cells will be on it` },
    { title: data.named("Lecture two"), day: "13", says: `the midterm has moved to january thirtieth ${stamp}` },
  ];
  for (const { title, day, says } of lectures) {
    const id = await data.recording(title, courseId);
    await adminClient().from("recordings").update({ created_at: `2026-01-${day}T15:00:00Z` }).eq("id", id).throwOnError();
    await data.transcript(id, says);
  }
  const exam = (says: string, dateWords: string, day: number) => ({
    type: "exam",
    title: midterm,
    quote: says,
    dateWords,
    when: { kind: "date", month: 1, day },
  });
  await stubScanAi({
    // The model names the item a later lecture is talking about: the first it was shown.
    items: [exam(lectures[0].says, "january twenty third", 23), { ...exam(lectures[1].says, "january thirtieth", 30), sameAs: 1 }],
    hints: [{ text: `Cells are examined ${stamp}`, quote: "cells will be on it" }],
  });

  await login(page, "pia");
  await openPlanner(page);
  await expect(main(page).getByText(/\d+ lectures? not checked yet/)).toBeVisible();
  await main(page).getByRole("button", { name: "Check now" }).click();
  await expect(main(page).getByRole("button", { name: "Check now" })).toHaveCount(0, { timeout: 30_000 });

  const row = group(page, "Next week").getByRole("listitem").filter({ hasText: midterm });
  await expect(row).toContainText("1 hint");
  await expect(row).toContainText("New date proposed");

  await itemButton(page, midterm).click();
  const panel = page.getByRole("dialog", { name: midterm });
  await expect(panel.getByRole("list", { name: "Exam hints" })).toContainText(`Cells are examined ${stamp}`);
  await expect(panel.getByRole("link", { name: lectures[0].title }).first()).toBeVisible();
  await expect(panel).toContainText("New date proposed: Fri, Jan 30, 2026");
  // A date typed but not saved gives way to the accepted one.
  await panel.getByLabel("Date").fill("2026-01-27");
  await panel.getByRole("button", { name: "Accept" }).click();
  await expect(panel.getByRole("button", { name: "Accept" })).toHaveCount(0);
  await expect(panel.getByLabel("Date")).toHaveValue("2026-01-30");
  await panel.getByRole("button", { name: "Cancel" }).click();
  await expect(group(page, "Later").getByRole("button", { name: midterm, exact: true })).toBeVisible();
  expect(await stored(midterm)).toMatchObject({ status: "confirmed", due_date: "2026-01-30" });

  // The course filter keeps this course's items only.
  const elsewhere = data.named("Elsewhere");
  await addItem({ title: elsewhere, due_date: "2026-01-16" });
  await page.reload();
  await main(page).getByRole("combobox", { name: "Course" }).click();
  await page.getByRole("option", { name: course, exact: true }).click();
  await expect(itemButton(page, midterm)).toBeVisible();
  await expect(itemButton(page, elsewhere)).toHaveCount(0);
});

test("a link opens an item, but never another user's", async ({ page }) => {
  const data = await arrangePia();
  const [mine, theirs] = [data.named("Linked"), data.named("Private")];
  const mineId = await addItem({ title: mine });
  const admin = adminClient();
  const owner = (await admin.from("folders").select("user_id").eq("id", ids.fern.anchor).single().throwOnError()).data!.user_id;
  const other = (await admin.from("planner_items").insert({ user_id: owner, type: "quiz", title: theirs }).select("id").single().throwOnError()).data!.id;

  await login(page, "pia");
  await page.goto(`/planner?item=${mineId}`);
  await expect(page.getByRole("dialog", { name: mine })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL("/planner");

  await page.goto(`/planner?item=${other}`);
  await expect(main(page).getByText("That item isn't in your Planner.")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText(theirs)).toHaveCount(0);
});

test("fits a phone, where the details are a sheet", async ({ page }) => {
  const data = await arrangePia();
  const title = data.named("A very long title without much room".repeat(2));
  await addItem({ title, due_date: "2026-01-16", status: "suggested" });
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "pia");
  await page.goto("/planner");

  const fits = () => page.evaluate(() => document.querySelector("main")!.scrollWidth <= 390 && document.documentElement.scrollWidth <= 390);
  await expect(itemButton(page, title)).toBeVisible();
  expect(await fits()).toBe(true);

  await itemButton(page, title).click();
  const panel = page.getByRole("dialog", { name: title });
  await expect(panel.getByRole("button", { name: "Confirm" })).toBeVisible();
  await expect.poll(async () => (await panel.boundingBox())?.width).toBe(390);
  await expect.poll(async () => {
    const box = (await panel.boundingBox())!;
    return Math.round(box.y + box.height);
  }).toBe(844);
});

test("a visitor is sent away", async ({ page }) => {
  await page.goto("/planner");
  await expect(page).toHaveURL("/");
});
