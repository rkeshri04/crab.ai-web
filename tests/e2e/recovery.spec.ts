import { expect, test, type Page } from "@playwright/test";
import { adminClient, interceptActions, startRecording, stopAndSave, stored } from "./support/recording";
import { login, say } from "./support/app";
import { arrange, main, recordingCard, remove, sidebarOf } from "./support/arrange";
import { ids } from "./support/data";

/** A recording that wasn't saved can be recovered, resumed or finished. */

/** The unfinished-recordings entry for one recording. */
const entry = (page: Page, title: string) => page.getByRole("list", { name: "Unfinished recordings" }).getByRole("listitem").filter({ hasText: title });

/** Waits until the session's first heartbeat has been noted in this browser. */
const heartbeatSaved = (page: Page) => page.waitForFunction(() => Object.keys(localStorage).some((k) => k.startsWith("crab:recording-activity:")));

test("text that never reached the server is uploaded on the next load, and the recording can be finished", async ({ page, context }) => {
  await login(page, "remy");
  const title = await startRecording(page, "Crashed");
  await heartbeatSaved(page);
  let failures = 0;
  await interceptActions(page, "uploads", async (route) => {
    failures++;
    await route.abort("failed");
  });
  await say(page, "only on this device");
  await expect.poll(() => failures, { timeout: 20_000 }).toBeGreaterThan(0);
  await page.close();
  expect((await stored(title)).chunks).toEqual([]);

  const next = await context.newPage();
  await login(next, "remy");
  await expect.poll(() => stored(title)).toEqual({ status: "recording", chunks: ["0:only on this device"] });
  await entry(next, title).getByRole("button", { name: "Finish & save" }).click();
  await expect(entry(next, title)).toHaveCount(0);
  expect(await stored(title)).toEqual({ status: "ready", chunks: ["0:only on this device"] });
});

test("resuming after a reload continues the same recording without overwriting it", async ({ page }) => {
  await login(page, "remy");
  const title = await startRecording(page, "Resumed");
  await heartbeatSaved(page);
  await say(page, "before the reload");
  await expect.poll(async () => (await stored(title)).chunks, { timeout: 20_000 }).toEqual(["0:before the reload"]);

  page.on("dialog", (dialog) => void dialog.accept()); // the leave warning
  await page.reload();
  await expect(page).toHaveURL("/");
  await entry(page, title).getByRole("button", { name: "Resume" }).click();
  await expect(page).toHaveURL("/recording");
  await expect(page.getByText("before the reload")).toBeVisible();

  await say(page, "after the reload");
  // Resumed from "/", it still ends up in its folder.
  await stopAndSave(page, ids.remy.folder);
  expect(await stored(title)).toEqual({ status: "ready", chunks: ["0:before the reload", "10001:after the reload"] });
  await expect(entry(page, title)).toHaveCount(0);
});

test("a recording that is live in another tab can't be taken over", async ({ page, context }) => {
  await login(page, "remy");
  const title = await startRecording(page, "Two tabs");

  const other = await context.newPage();
  await login(other, "remy");
  await expect(entry(other, title)).toContainText("Open in another tab.");
  await expect(entry(other, title).getByRole("button", { name: "Resume" })).toBeDisabled();
  await expect(entry(other, title).getByRole("button", { name: "Finish & save" })).toBeDisabled();
});

test("recent activity from another device blocks recovery; an idle recording can be finished", async ({ page }) => {
  const stamp = Date.now();
  const live = `Other device ${stamp}`;
  const idle = `Abandoned ${stamp}`;
  const admin = adminClient();
  const { data: owner } = await admin.from("folders").select("user_id").eq("id", ids.remy.folder).single().throwOnError();
  const row = { user_id: owner!.user_id, folder_id: ids.remy.folder, status: "recording" };
  // Inserted separately: a bulk insert would send null for the live row's missing updated_at.
  await admin.from("recordings").insert({ ...row, title: live }).throwOnError();
  await admin.from("recordings").insert({ ...row, title: idle, updated_at: "2026-01-01T00:00:00Z" }).throwOnError();

  await login(page, "remy");
  await expect(entry(page, live)).toContainText("another device");
  await expect(entry(page, live).getByRole("button", { name: "Finish & save" })).toBeDisabled();
  await entry(page, idle).getByRole("button", { name: "Finish & save" }).click();
  await expect(entry(page, idle)).toHaveCount(0);
  expect((await stored(idle)).status).toBe("ready");
  expect((await stored(live)).status).toBe("recording");
});

test("a recording left with the Back button is offered for resuming at once", async ({ page }) => {
  await login(page, "remy");
  const title = await startRecording(page, "Left");
  await heartbeatSaved(page);
  await say(page, "left early");
  await page.goBack();
  await page.getByRole("dialog", { name: "Leave this recording?" }).getByRole("button", { name: "Leave" }).click();
  await expect(page).toHaveURL("/");
  await expect(entry(page, title).getByRole("button", { name: "Resume" })).toBeEnabled();
});

test("the dashboard card shows the last words of a recording that was just left", async ({ page }) => {
  await login(page, "remy");
  const title = await startRecording(page, "Fresh card");
  // Left before the periodic flush, so the text is only uploaded on the way out.
  await say(page, "said just before leaving");
  await page.goBack();
  await page.getByRole("dialog", { name: "Leave this recording?" }).getByRole("button", { name: "Leave" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("main").locator(".cursor-pointer", { hasText: title })).toContainText("said just before leaving");
});

test("a deleted unfinished recording isn't offered, and is again once restored", async ({ page }) => {
  const data = await arrange(ids.remy.folder);
  const title = data.named("Binned");
  await data.recording(title, ids.remy.folder, { status: "recording", updated_at: "2026-01-01T00:00:00Z" });
  await login(page, "remy");
  await expect(entry(page, title)).toBeVisible();
  const card = recordingCard(page, title);
  await expect(card).toContainText("Not saved");
  await expect(card).not.toContainText("Duration:");

  await remove(main(page), title);
  // At once, without leaving the dashboard.
  await expect(entry(page, title)).toHaveCount(0);

  await sidebarOf(page).getByRole("link", { name: "Trash", exact: true }).click();
  await main(page).getByRole("button", { name: `Restore ${title}` }).click();
  await expect(main(page).getByRole("status")).toContainText(`Restored “${title}”`);
  await sidebarOf(page).getByRole("link", { name: "Home", exact: true }).click();
  await expect(entry(page, title).getByRole("button", { name: "Finish & save" })).toBeEnabled();
});
