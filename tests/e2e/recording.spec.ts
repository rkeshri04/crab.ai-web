import { expect, test } from "@playwright/test";
import { lastWords, login, openFolder, recognizers, say, stubScanAi } from "./support/app";
import { ids } from "./support/data";
import { adminClient, startRecording, stopAndSave, stored } from "./support/recording";

/** Full live-recording flow: start → speak → switch language → stop → saved → viewable. */
test("live recording is transcribed, saved and viewable", async ({ page }) => {
  const title = "Bring the lab coat";
  await stubScanAi({ items: [{ type: "prep", title, quote: "hello world from the lecture hall" }] });
  await login(page, "riley");
  await openFolder(page, "Recordings");

  // Start
  await page.getByRole("button", { name: "New Recording" }).click();
  await page.getByLabel("Recording Title").fill("Live Flow Test");
  await page.getByRole("button", { name: "Start Transcribing" }).click();
  await expect(page).toHaveURL("/recording");
  await expect(page.getByText("RECORDING", { exact: true })).toBeVisible();
  await expect(page.getByText("Live Flow Test")).toBeVisible();
  await expect(page.getByText("Listening...")).toBeVisible();

  // Speak (interim text shows immediately, final text is kept)
  await say(page, "hello", false);
  await expect(page.getByText("hello")).toBeVisible();
  await say(page, "hello world from the lecture hall", true);
  await expect(page.getByText("hello world from the lecture hall")).toBeVisible();

  // Switch language mid-session: previous text is kept, recognition restarts in Spanish
  await page.getByRole("combobox").click();
  await page.getByRole("option", { name: "Spanish" }).click();
  await expect(page.getByText("Language: Spanish")).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __speech: { langs: string[] } }).__speech.langs.at(-1))).toBe("es-ES");
  await say(page, "hola a todos", true);
  await expect(page.getByText("hello world from the lecture hall hola a todos")).toBeVisible();

  // Stop: cancel first, then confirm
  await page.getByRole("button", { name: "Stop & Save" }).click();
  const dialog = page.getByRole("dialog", { name: "Stop recording?" });
  await dialog.getByRole("button", { name: "Continue recording" }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: "Stop & Save" }).click();
  await dialog.getByRole("button", { name: "Stop & Save" }).click();

  // Back in its folder, with a saved recording
  await expect(page).toHaveURL(`/f/${ids.riley.folder}`);
  const card = page.getByRole("main").locator(".cursor-pointer", { hasText: "Live Flow Test" });
  await expect(card).toContainText("Duration:");
  await expect(card).toContainText("hello world from the lecture hall");

  // Both chunks (before and after the language switch) are saved, in order
  await card.click();
  await expect(page.getByRole("heading", { name: "Live Flow Test" })).toBeVisible();
  const transcript = page.locator(".whitespace-pre-line");
  await expect(transcript).toContainText("hola a todos"); // loads asynchronously
  const body = await transcript.innerText();
  expect(body.indexOf("hello world from the lecture hall")).toBeGreaterThanOrEqual(0);
  expect(body.indexOf("hola a todos")).toBeGreaterThan(body.indexOf("hello world from the lecture hall"));

  // Saving also scanned it for the Planner, in the background.
  const recordingId = new URL(page.url()).pathname.split("/").at(-1)!;
  await expect
    .poll(async () => (await adminClient().from("planner_items").select("title, status").eq("recording_id", recordingId)).data)
    .toEqual([{ title, status: "suggested" }]);
});

test("a recording made from the top level goes into the folder chosen for it", async ({ page }) => {
  await login(page, "riley");
  const title = `Nested ${Date.now()}`;
  await page.getByRole("button", { name: "New Recording" }).click();
  const dialog = page.getByRole("dialog", { name: "New Recording" });
  await dialog.getByLabel("Recording Title").fill(title);

  // Nothing is chosen at "/", and nothing starts without a folder.
  const saveTo = dialog.getByRole("combobox", { name: "Save to" });
  const start = dialog.getByRole("button", { name: "Start Transcribing" });
  await expect(saveTo).toHaveText("Choose a folder");
  await expect(start).toBeDisabled();
  await saveTo.click();
  await page.getByRole("option", { name: "Recordings / Physics", exact: true }).click();
  await expect(saveTo).toContainText("Home / Recordings / Physics");
  await start.click();
  await expect(page.getByText("Listening...")).toBeVisible();

  await say(page, "force equals mass times acceleration");
  await stopAndSave(page, ids.riley.physics);
  const main = page.getByRole("main");
  const card = main.locator(".cursor-pointer", { hasText: title });
  await expect(card).toContainText("Duration:");

  // The recording shows the way back to its folder.
  await card.click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  const crumbs = main.getByRole("navigation", { name: "Breadcrumb" });
  await expect(crumbs.getByRole("button", { name: "Recordings" })).toBeVisible();
  // Only the recording's page has this crumb as a menu, and its loading screen
  // too: a menu opened there stays open when the transcript arrives.
  await crumbs.getByRole("button", { name: "Physics" }).click();
  await expect(page.getByText("force equals mass times acceleration")).toBeVisible();
  await page.getByRole("menuitem", { name: "Open Physics" }).click();
  await expect(page).toHaveURL(`/f/${ids.riley.physics}`);
});

test("a new recording goes into the open folder unless another is chosen", async ({ page }) => {
  await login(page, "riley");
  await openFolder(page, "Recordings");
  const open = page.getByRole("button", { name: "New Recording" });
  const dialog = page.getByRole("dialog", { name: "New Recording" });
  const saveTo = dialog.getByRole("combobox", { name: "Save to" });

  await open.click();
  await expect(saveTo).toContainText("Home / Recordings");
  await saveTo.click();
  await page.getByRole("option", { name: "Recordings / Physics", exact: true }).click();
  await expect(saveTo).toContainText("Home / Recordings / Physics");

  // A choice that was cancelled isn't kept.
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await open.click();
  await expect(saveTo).toContainText("Home / Recordings");
  await expect(saveTo).not.toContainText("Physics");
});

test("a recording whose folder was deleted elsewhere isn't started, and the dialog says why", async ({ page }) => {
  await login(page, "riley");
  const admin = adminClient();
  const { data: parent } = await admin.from("folders").select("user_id").eq("id", ids.riley.folder).single().throwOnError();
  const name = `Gone ${Date.now()}`;
  await admin.from("folders").insert({ user_id: parent!.user_id, parent_id: ids.riley.folder, name }).throwOnError();
  await page.reload();

  await page.getByRole("button", { name: "New Recording" }).click();
  const dialog = page.getByRole("dialog", { name: "New Recording" });
  await dialog.getByLabel("Recording Title").fill("Nowhere to go");
  await dialog.getByRole("combobox", { name: "Save to" }).click();
  await page.getByRole("option", { name: `Recordings / ${name}`, exact: true }).click();
  await admin.from("folders").delete().eq("name", name).throwOnError();
  await dialog.getByRole("button", { name: "Start Transcribing" }).click();

  await expect(dialog.getByRole("alert")).toHaveText("That folder no longer exists.");
  // The data is read again, so the folder can't be chosen anymore. The title is kept.
  await expect(dialog.getByRole("combobox", { name: "Save to" })).toHaveText("Choose a folder");
  await expect(dialog.getByLabel("Recording Title")).toHaveValue("Nowhere to go");
  await expect(page).toHaveURL("/");
});

test("reloading the live session goes back to the dashboard", async ({ page }) => {
  await login(page, "nina");
  await openFolder(page, "Drafts");
  await page.getByRole("button", { name: "New Recording" }).click();
  await page.getByLabel("Recording Title").fill(`Reload ${Date.now()}`);
  await page.getByRole("button", { name: "Start Transcribing" }).click();
  await expect(page.getByText("Listening...")).toBeVisible();

  await page.reload();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { name: "Good morning, Nina" })).toBeVisible();

  // Opening /recording directly does the same.
  await page.goto("/recording");
  await expect(page).toHaveURL("/");
});

test("the microphone can be muted and unmuted from the keyboard, on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "uma");
  const title = await startRecording(page, "Muted");
  const mute = page.getByRole("button", { name: "Mute microphone" });
  await expect(mute).toHaveAttribute("aria-pressed", "false");
  await expect(mute).toBeInViewport({ ratio: 1 });

  await lastWords(page, "said before muting");
  await mute.press("Enter");
  await expect(mute).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("MUTED", { exact: true })).toBeVisible();
  await expect(page.getByText("said before muting")).toBeVisible();

  const before = await recognizers(page);
  await mute.press("Enter");
  await expect.poll(() => recognizers(page)).toBe(before + 1);
  await expect(page.getByText("RECORDING", { exact: true })).toBeVisible();
  await say(page, "and after");
  await stopAndSave(page, ids.uma.folder);
  expect((await stored(title)).chunks.join(" ")).toMatch(/said before muting.*and after/);
});
