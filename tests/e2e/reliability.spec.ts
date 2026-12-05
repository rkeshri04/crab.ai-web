import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page, type Route } from "@playwright/test";
import type { Database } from "../../src/lib/supabase/database.types";
import { login, say } from "./support/app";
import { ids, LONG_RECORDING_CHUNKS } from "./support/data";
import { resolveSupabase } from "./support/env";

/** A recording in progress survives failed uploads, a closed tab and accidental navigation. */

const { url, secretKey } = resolveSupabase();
const admin = createClient<Database>(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });

/** What the database holds for a recording. */
async function stored(title: string) {
  const { data, error } = await admin
    .from("recordings")
    .select("status, chunks(chunk_index, transcript)")
    .eq("title", title)
    .order("chunk_index", { referencedTable: "chunks" })
    .single();
  if (error) throw error;
  return { status: data.status, chunks: data.chunks.map((c) => `${c.chunk_index}:${c.transcript}`) };
}

async function startRecording(page: Page, name: string) {
  const title = `${name} ${Date.now()}`;
  await page.getByRole("button", { name: "New Recording" }).click();
  await page.getByLabel("Recording Title").fill(title);
  await page.getByRole("button", { name: "Start Transcribing" }).click();
  await expect(page.getByText("Listening...")).toBeVisible();
  return title;
}

async function stopAndSave(page: Page) {
  await page.getByRole("button", { name: "Stop & Save" }).click();
  await page.getByRole("dialog", { name: "Stop recording?" }).getByRole("button", { name: "Stop & Save" }).click();
  await expect(page).toHaveURL("/");
}

/** Server Actions called from the live session. Only Stop & Save sends the duration. */
async function interceptActions(page: Page, which: "all" | "uploads", handle: (route: Route) => Promise<void> | void) {
  await page.route("**/recording", async (route) => {
    const request = route.request();
    const isAction = request.method() === "POST" && "next-action" in request.headers();
    if (!isAction || (which === "uploads" && request.postData()?.includes('"seconds"'))) return route.fallback();
    await handle(route);
  });
}

/** Turns off the periodic flush, so a test can tell what else saves the text. */
async function disablePeriodicFlush(page: Page) {
  await page.addInitScript(() => {
    const original = window.setInterval.bind(window);
    window.setInterval = ((handler: TimerHandler, delay?: number) => (delay === 5_000 ? 0 : original(handler, delay))) as typeof window.setInterval;
  });
}

test("text reaches the server during the recording and stays there if the tab dies", async ({ page }) => {
  await login(page, "uma");
  const title = await startRecording(page, "Dying tab");

  await say(page, "first sentence");
  await expect.poll(() => stored(title), { timeout: 20_000 }).toEqual({ status: "recording", chunks: ["0:first sentence"] });
  await say(page, "second sentence");
  await expect.poll(async () => (await stored(title)).chunks, { timeout: 20_000 }).toEqual(["0:first sentence", "1:second sentence"]);

  await page.close(); // no Stop & Save, no unload handlers
  expect((await stored(title)).chunks).toEqual(["0:first sentence", "1:second sentence"]);
});

test("failed uploads are retried, each chunk arriving once", async ({ page }) => {
  await login(page, "uma");
  const title = await startRecording(page, "Offline");
  let failures = 0;
  await interceptActions(page, "all", async (route) => {
    failures++;
    await route.abort("internetdisconnected");
  });

  await say(page, "said while offline");
  await expect.poll(() => failures, { timeout: 20_000 }).toBeGreaterThan(0);
  await expect(page.getByText("RECORDING", { exact: true })).toBeVisible();
  expect((await stored(title)).chunks).toEqual([]);

  await page.unroute("**/recording");
  await expect.poll(async () => (await stored(title)).chunks, { timeout: 20_000 }).toEqual(["0:said while offline"]);

  await say(page, "said after reconnecting");
  await stopAndSave(page);
  expect(await stored(title)).toEqual({ status: "ready", chunks: ["0:said while offline", "1:said after reconnecting"] });
});

test("Stop & Save sends whatever could not be uploaded", async ({ page }) => {
  await login(page, "uma");
  const title = await startRecording(page, "Uploads down");
  let failures = 0;
  await interceptActions(page, "uploads", async (route) => {
    failures++;
    await route.abort("failed");
  });

  await say(page, "never uploaded early");
  await expect.poll(() => failures, { timeout: 20_000 }).toBeGreaterThan(0);
  await stopAndSave(page);
  expect(await stored(title)).toEqual({ status: "ready", chunks: ["0:never uploaded early"] });
});

test("a failed save keeps the text, and saving again succeeds", async ({ page }) => {
  await login(page, "uma");
  const title = await startRecording(page, "Retry save");
  let failures = 0;
  await interceptActions(page, "all", async (route) => {
    failures++;
    await route.abort("failed");
  });

  await say(page, "keep me");
  await page.getByRole("button", { name: "Stop & Save" }).click();
  await page.getByRole("dialog", { name: "Stop recording?" }).getByRole("button", { name: "Stop & Save" }).click();
  await expect(page.getByRole("button", { name: "Stop & Save" })).toBeEnabled();
  expect(failures).toBeGreaterThan(0);
  await expect(page).toHaveURL("/recording");

  await page.unroute("**/recording");
  await stopAndSave(page);
  expect(await stored(title)).toEqual({ status: "ready", chunks: ["0:keep me"] });
});

test("hiding the page saves the latest text at once", async ({ page }) => {
  await disablePeriodicFlush(page);
  await login(page, "uma");
  const title = await startRecording(page, "Hidden");
  await say(page, "just before switching tabs");

  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(async () => (await stored(title)).chunks).toEqual(["0:just before switching tabs"]);
});

test("closing or reloading the tab asks first", async ({ page }) => {
  await login(page, "uma");
  await startRecording(page, "Close warning");

  const prompt = page.waitForEvent("dialog");
  await page.close({ runBeforeUnload: true });
  const dialog = await prompt;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await expect(page.getByText("RECORDING", { exact: true })).toBeVisible();
});

test("the Back button asks before leaving the recording", async ({ page }) => {
  await login(page, "uma");
  const title = await startRecording(page, "Back button");

  // Hold the first upload open, so Back arrives while it is in flight.
  let held: Route | undefined;
  await interceptActions(page, "uploads", async (route) => {
    if (held) return route.fallback();
    held = route;
  });
  await say(page, "before going back");
  await expect.poll(() => held !== undefined, { timeout: 20_000 }).toBe(true);

  const leaveDialog = page.getByRole("dialog", { name: "Leave this recording?" });
  await page.goBack();
  await expect(leaveDialog).toBeVisible();
  await expect(page).toHaveURL("/recording");
  await leaveDialog.getByRole("button", { name: "Stay" }).click();
  await expect(leaveDialog).toHaveCount(0);
  await held!.continue();

  // The same recording carries on, and uploads still work.
  await expect(page.getByText("before going back")).toBeVisible();
  await say(page, "still here");
  await expect.poll(async () => (await stored(title)).chunks, { timeout: 20_000 }).toEqual(["0:before going back", "1:still here"]);

  // Leaving saves the last words and goes to the dashboard.
  await say(page, "goodbye");
  await page.goBack();
  await leaveDialog.getByRole("button", { name: "Leave" }).click();
  await expect(page).toHaveURL("/");
  await expect
    .poll(() => stored(title))
    .toEqual({ status: "recording", chunks: ["0:before going back", "1:still here", "2:goodbye"] });
  await page.goBack();
  await expect(page).toHaveURL("/");
});

test("a transcript longer than one page of chunks is shown in full", async ({ page }) => {
  await login(page, "uma");
  await page.goto(`/r/${ids.uma.longRecording}`);
  const transcript = page.locator(".whitespace-pre-line");
  await expect(transcript).toContainText(`part-${LONG_RECORDING_CHUNKS - 1}.`);
  await expect(transcript).toContainText("part-0.");
});
