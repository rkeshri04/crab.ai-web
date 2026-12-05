import { expect, test, type Page } from "@playwright/test";
import { login, recognizers, say, setPageVisibility, wakeLocks } from "./support/app";
import { FIXED_NOW } from "./support/data";
import { startRecording, stored } from "./support/recording";

/** The computer is kept awake while recording, and the user hears about it when that fails. */

const status = (page: Page) => page.getByRole("status").filter({ hasText: "lid open" });

async function stopAndSave(page: Page) {
  await page.getByRole("button", { name: "Stop & Save" }).click();
  await page.getByRole("dialog", { name: "Stop recording?" }).getByRole("button", { name: "Stop & Save" }).click();
  await expect(page).toHaveURL("/");
}

test("the screen is kept awake from the start until Stop & Save", async ({ page }) => {
  await login(page, "uma");
  await startRecording(page, "Awake");
  await expect(status(page)).toContainText("Keeping the screen awake");
  expect(await wakeLocks(page)).toEqual({ requests: 1, held: 1 });

  await stopAndSave(page);
  await expect.poll(async () => (await wakeLocks(page)).held).toBe(0);
});

test("the wake lock is taken again after switching tabs", async ({ page }) => {
  await login(page, "uma");
  await startRecording(page, "Tab switch");
  await expect.poll(async () => (await wakeLocks(page)).held).toBe(1);

  await setPageVisibility(page, "hidden");
  expect((await wakeLocks(page)).held).toBe(0);
  await setPageVisibility(page, "visible");
  await expect.poll(() => wakeLocks(page)).toEqual({ requests: 2, held: 1 });
  await expect(status(page)).toContainText("Keeping the screen awake");
});

test("leaving the recording releases the wake lock", async ({ page }) => {
  await login(page, "uma");
  await startRecording(page, "Leaving");
  await expect.poll(async () => (await wakeLocks(page)).held).toBe(1);

  await page.goBack();
  await page.getByRole("dialog", { name: "Leave this recording?" }).getByRole("button", { name: "Leave" }).click();
  await expect(page).toHaveURL("/");
  await expect.poll(async () => (await wakeLocks(page)).held).toBe(0);
});

for (const mode of ["deny", "missing"] as const) {
  test(`recording carries on, with a warning, when the wake lock is ${mode === "deny" ? "refused" : "unsupported"}`, async ({ page }) => {
    await page.addInitScript((value) => Object.assign(window, { __wakeMode: value }), mode);
    await login(page, "uma");
    const title = await startRecording(page, `No lock ${mode}`);
    await expect(status(page)).toContainText("Couldn't keep the screen awake");

    await say(page, "still recorded");
    await stopAndSave(page);
    expect(await stored(title)).toEqual({ status: "ready", chunks: ["0:still recorded"] });
  });
}

test("after the computer sleeps, recording restarts and the gap is shown", async ({ page }) => {
  await login(page, "uma");
  const title = await startRecording(page, "Slept");
  await say(page, "before sleeping");
  const before = await recognizers(page);

  // The clock jumps ahead, as it does across sleep.
  await page.clock.setFixedTime(new Date(FIXED_NOW.getTime() + 5 * 60_000));
  const warning = page.getByRole("alert").filter({ hasText: "Part of this recording is missing" });
  await expect(warning).toContainText("About 5 min at 00:00");
  await expect.poll(() => recognizers(page)).toBe(before + 1);
  await warning.getByRole("button", { name: "Dismiss" }).click();
  await expect(warning).toHaveCount(0);

  await say(page, "after waking");
  await stopAndSave(page);
  expect((await stored(title)).chunks.join(" ")).toMatch(/before sleeping.*after waking/);
});
