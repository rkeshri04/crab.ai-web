import { expect, test, type Page, type Route } from "@playwright/test";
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
  await sidebarOf(page).getByRole("link", { name: "Planner", exact: true }).click();
  await expect(page).toHaveURL("/planner");
  await expect(heading(page, "Planner")).toBeVisible();
}

const group = (page: Page, name: string) => main(page).getByRole("list", { name });
const itemButton = (page: Page, title: string) => main(page).getByRole("button", { name: title, exact: true });
const doneBox = (page: Page, title: string) => main(page).getByRole("checkbox", { name: `Done: ${title}` });
const viewButton = (page: Page, name: "Timeline" | "Calendar") => main(page).getByRole("button", { name, exact: true });
/** A day of the calendar, whose name goes on to say how much is on it. */
const day = (page: Page, date: string) => main(page).getByRole("button", { name: new RegExp(`^${date}, `) });
const fitsPhone = (page: Page) =>
  page.evaluate(() => document.querySelector("main")!.scrollWidth <= 390 && document.documentElement.scrollWidth <= 390);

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
  // The page is ahead of the save.
  await expect.poll(async () => [(await stored(first))?.status, (await stored(second))?.status]).toEqual(["confirmed", "dismissed"]);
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
  await expect.poll(async () => (await stored(title))?.done_at).not.toBeNull();

  await itemButton(page, title).press("Enter");
  await panel.getByRole("button", { name: "Delete", exact: true }).click();
  await panel.getByRole("button", { name: "Yes, delete" }).click();
  await expect(panel).toHaveCount(0);
  await expect(itemButton(page, title)).toHaveCount(0);
  expect(await stored(title)).toBeNull();
});

test("a tick shows before it is saved, and is undone if the save fails", async ({ page }) => {
  const data = await arrangePia();
  const title = data.named("Lab report");
  await addItem({ title, due_date: "2026-01-16" });
  await login(page, "pia");
  await openPlanner(page);
  await main(page).getByRole("list", { name: "This week" }).waitFor();

  // Server Actions are the page's only POSTs with this header: each one waits here.
  const held: Route[] = [];
  let offline = false;
  await page.route("**/planner*", async (route) => {
    if (!route.request().headers()["next-action"]) await route.fallback();
    else if (offline) await route.abort();
    else held.push(route);
  });

  await doneBox(page, title).click();
  // Moved while the save is still on its way.
  await expect(itemButton(page, title)).toBeHidden();
  await main(page).getByText(/^Done \(\d+\)$/).click();
  await expect(group(page, "Done").getByRole("button", { name: title, exact: true })).toBeVisible();
  await expect(doneBox(page, title)).toBeChecked();
  await expect(doneBox(page, title)).toBeEnabled();
  expect((await stored(title))?.done_at).toBeNull();

  // The panel still opens, and shows the tick.
  await itemButton(page, title).click();
  const panel = page.getByRole("dialog", { name: title });
  await expect(panel.getByRole("checkbox", { name: "Done" })).toBeChecked();
  await panel.getByRole("button", { name: "Delete", exact: true }).click();
  await panel.getByRole("button", { name: "Yes, delete" }).click();
  await expect(panel).toHaveCount(0);
  await expect(itemButton(page, title)).toHaveCount(0);
  await expect(heading(page, "Planner")).toBeFocused();

  // One is sent at a time, also after the address has changed: fail it and the rest.
  await expect.poll(() => held.length).toBe(1);
  offline = true;
  await held[0].abort();
  await expect(main(page).getByText("Couldn't reach the server. Check your connection.")).toBeVisible();
  await expect(group(page, "This week").getByRole("button", { name: title, exact: true })).toBeVisible();
  await expect(doneBox(page, title)).not.toBeChecked();
  await expect(doneBox(page, title)).toHaveCSS("cursor", "pointer");
});

test("the panel's done box is saved with Save and dropped with Cancel", async ({ page }) => {
  const data = await arrangePia();
  const title = data.named("Worksheet");
  await addItem({ title, due_date: "2026-01-16" });
  await login(page, "pia");
  await openPlanner(page);

  await itemButton(page, title).click();
  const panel = page.getByRole("dialog", { name: title });
  const box = panel.getByRole("checkbox", { name: "Done" });
  const saveButton = panel.getByRole("button", { name: "Save" });
  await expect(box).toHaveCSS("cursor", "pointer");
  await expect(saveButton).toBeDisabled();
  await box.click();
  await expect(box).toBeChecked();
  await expect(saveButton).toBeEnabled();
  // Ticked back, there is nothing to save.
  await box.click();
  await expect(saveButton).toBeDisabled();

  await box.click();
  await panel.getByRole("button", { name: "Cancel" }).click();
  await expect(panel).toHaveCount(0);
  await expect(doneBox(page, title)).not.toBeChecked();
  expect((await stored(title))?.done_at).toBeNull();

  await itemButton(page, title).click();
  await expect(box).not.toBeChecked();
  await box.press("Space");
  await saveButton.press("Enter");
  await expect(panel).toHaveCount(0);
  expect((await stored(title))?.done_at).not.toBeNull();
  await main(page).getByText(/^Done \(\d+\)$/).click();
  await expect(group(page, "Done").getByRole("button", { name: title, exact: true })).toBeVisible();

  // Another edit leaves when it was done alone.
  const doneAt = (await stored(title))?.done_at;
  await itemButton(page, title).click();
  await panel.getByLabel("Notes").fill("Page 4");
  await saveButton.click();
  await expect(panel).toHaveCount(0);
  expect(await stored(title)).toMatchObject({ done_at: doneAt, notes: "Page 4" });
});

test("saves made while panels open and close reach the database in order", async ({ page }) => {
  const data = await arrangePia();
  const title = data.named("Reading");
  await addItem({ title, due_date: "2026-01-16" });
  await login(page, "pia");
  await openPlanner(page);
  await main(page).getByRole("list", { name: "This week" }).waitFor();

  const held: Route[] = [];
  let holding = true;
  await page.route("**/planner*", async (route) => {
    if (holding && route.request().headers()["next-action"]) held.push(route);
    else await route.fallback();
  });

  await doneBox(page, title).click();
  await main(page).getByText(/^Done \(\d+\)$/).click();
  await itemButton(page, title).click();
  const panel = page.getByRole("dialog", { name: title });
  await panel.getByRole("checkbox", { name: "Done" }).click();
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(panel.getByRole("button", { name: "Saving…" })).toBeVisible();

  // The row's tick, then the panel's untick: the second only goes once the first is answered.
  await expect.poll(() => held.length).toBe(1);
  holding = false;
  await held[0].continue();
  await expect(main(page).getByRole("status").filter({ hasText: "Marked as done" })).toHaveCount(1);
  await expect(panel).toHaveCount(0);
  await expect(doneBox(page, title)).not.toBeChecked();
  expect((await stored(title))?.done_at).toBeNull();
  await page.reload();
  await expect(doneBox(page, title)).not.toBeChecked();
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

  await expect(itemButton(page, title)).toBeVisible();
  expect(await fitsPhone(page)).toBe(true);

  await itemButton(page, title).click();
  const panel = page.getByRole("dialog", { name: title });
  await expect(panel.getByRole("button", { name: "Confirm" })).toBeVisible();
  await expect.poll(async () => (await panel.boundingBox())?.width).toBe(390);
  await expect.poll(async () => {
    const box = (await panel.boundingBox())!;
    return Math.round(box.y + box.height);
  }).toBe(844);
});

test("the calendar is used with the keyboard, and the view is remembered", async ({ page }) => {
  const data = await arrangePia();
  const [dated, undated] = [data.named("Poster"), data.named("Someday")];
  await addItem({ title: dated, due_date: "2026-02-19" });
  await addItem({ title: undated });
  await login(page, "pia");
  await openPlanner(page);

  await viewButton(page, "Calendar").press("Enter");
  await expect(viewButton(page, "Calendar")).toHaveAttribute("aria-pressed", "true");
  await expect(group(page, "No date").getByRole("button", { name: undated, exact: true })).toBeVisible();

  // Today is the one day in the tab order, and the keys move from it.
  const today = day(page, "Thursday, January 15, 2026");
  await expect(today).toHaveAttribute("tabindex", "0");
  await expect(today).toHaveAttribute("aria-current", "date");
  await expect(main(page).locator('[data-day][tabindex="0"]')).toHaveCount(1);
  await today.focus();
  await page.keyboard.press("ArrowRight");
  await expect(day(page, "Friday, January 16, 2026")).toBeFocused();
  await page.keyboard.press("PageDown");
  await expect(day(page, "Monday, February 16, 2026")).toBeFocused();
  await expect(main(page).getByRole("heading", { name: "February 2026" })).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("End");
  await expect(day(page, "Sunday, February 22, 2026")).toBeFocused();
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowLeft");

  const chosen = day(page, "Thursday, February 19, 2026");
  await expect(chosen).toBeFocused();
  await expect(chosen).toHaveAccessibleName(/, \d+ items?/);
  const row = group(page, "Thursday, February 19, 2026").getByRole("button", { name: dated, exact: true });
  await expect(row).toBeVisible();

  // The calendar follows an item to its new date.
  await row.press("Enter");
  const panel = page.getByRole("dialog", { name: dated });
  await panel.getByLabel("Date").fill("2026-03-05");
  await panel.getByRole("button", { name: "Save" }).press("Enter");
  await expect(panel).toHaveCount(0);
  await expect(group(page, "Thursday, March 5, 2026").getByRole("button", { name: dated, exact: true })).toBeFocused();

  await page.reload();
  await expect(viewButton(page, "Calendar")).toHaveAttribute("aria-pressed", "true");
  await main(page).getByRole("button", { name: "Next month" }).click();
  await expect(main(page).getByRole("heading", { name: "February 2026" })).toBeVisible();
  await main(page).getByRole("button", { name: "Today", exact: true }).click();
  await expect(main(page).getByRole("heading", { name: "January 2026" })).toBeVisible();

  // And to the date of an item just added.
  const added = data.named("Added");
  await main(page).getByRole("button", { name: "Add", exact: true }).click();
  const add = page.getByRole("dialog", { name: "Add to Planner" });
  await add.getByLabel("Title").fill(added);
  await add.getByLabel("Date").fill("2026-04-02");
  await add.getByLabel("Title").press("Enter");
  await expect(group(page, "Thursday, April 2, 2026").getByRole("button", { name: added, exact: true })).toBeVisible();

  await viewButton(page, "Timeline").click();
  await expect(main(page).getByRole("grid")).toHaveCount(0);
  await expect(itemButton(page, dated)).toBeVisible();
  await expect(itemButton(page, undated)).toBeVisible();
});

test("the calendar fits a phone, with dots and the chosen day under it", async ({ page }) => {
  const data = await arrangePia();
  const title = data.named("A very long title without much room".repeat(2));
  await addItem({ title, due_date: "2026-01-22", status: "suggested" });
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "pia");
  await page.goto("/planner");
  await viewButton(page, "Calendar").click();

  const cell = day(page, "Thursday, January 22, 2026");
  await expect(cell).toHaveAccessibleName(/suggested$/);
  // The cell shows dots; the title is in the list once the day is chosen.
  await expect(cell.getByText(title)).toBeHidden();
  await cell.click();
  await expect(group(page, "Thursday, January 22, 2026").getByRole("button", { name: title, exact: true })).toBeVisible();
  expect(await fitsPhone(page)).toBe(true);
});

test("a visitor is sent away", async ({ page }) => {
  await page.goto("/planner");
  await expect(page).toHaveURL("/");
});
