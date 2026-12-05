import { expect, test, type Page } from "@playwright/test";
import { failSpeech, lastWords, login, openFolder, recognizers, say } from "./support/app";
import { startRecording, stored } from "./support/recording";

/** The other ways text could be lost: the last words, a broken local store and failing speech recognition. */

async function stopAndSave(page: Page) {
  await page.getByRole("button", { name: "Stop & Save" }).click();
  await page.getByRole("dialog", { name: "Stop recording?" }).getByRole("button", { name: "Stop & Save" }).click();
  await expect(page).toHaveURL("/");
}

const problem = (page: Page, title: string) => page.getByRole("alert").filter({ hasText: title });

test("words delivered while stopping are saved", async ({ page }) => {
  await login(page, "uma");
  const title = await startRecording(page, "Last words");
  await say(page, "and in conclusion", false);
  await lastWords(page, "and in conclusion thank you");
  await stopAndSave(page);
  expect(await stored(title)).toEqual({ status: "ready", chunks: ["0:and in conclusion thank you"] });
});

for (const [name, method] of [
  ["writing", "add"],
  ["reading", "getAll"],
] as const) {
  test(`nothing is lost, and the user is told, when local storage stops ${name}`, async ({ page }) => {
    await login(page, "uma");
    const title = await startRecording(page, `Broken ${name}`);
    await page.evaluate((broken) => {
      const fail = () => {
        throw new DOMException("disk full", "QuotaExceededError");
      };
      // Reading is broken along with writing: neither may cost any text.
      for (const key of broken === "add" ? ["add"] : ["add", "getAll"]) Object.assign(IDBObjectStore.prototype, { [key]: fail });
    }, method);

    await say(page, "only in memory");
    await expect(problem(page, "Can't keep a copy on this device")).toBeVisible({ timeout: 20_000 });
    await say(page, "and the end");
    await stopAndSave(page);
    expect((await stored(title)).chunks.join(" ")).toMatch(/only in memory.*and the end/);
  });
}

test("a blocked microphone is shown until it works again", async ({ page }) => {
  await login(page, "uma");
  const title = await startRecording(page, "Blocked mic");
  const before = await recognizers(page);
  await failSpeech(page, "not-allowed");

  const alert = problem(page, "Microphone access is blocked");
  await expect(alert).toBeVisible();
  await expect(page.getByText("NOT LISTENING", { exact: true })).toBeVisible();
  expect(await recognizers(page)).toBe(before); // no pointless restarting

  await alert.getByRole("button", { name: "Try again" }).click();
  await say(page, "now it works");
  await expect(alert).toHaveCount(0);
  await expect(page.getByText("RECORDING", { exact: true })).toBeVisible();
  await stopAndSave(page);
  expect((await stored(title)).chunks).toEqual(["0:now it works"]);
});

test("a network failure is shown and retried automatically", async ({ page }) => {
  await login(page, "uma");
  await startRecording(page, "Speech offline");
  const before = await recognizers(page);
  await failSpeech(page, "network");

  const alert = problem(page, "Speech recognition can't connect");
  await expect(alert).toBeVisible();
  await expect.poll(() => recognizers(page)).toBe(before + 1);
  await say(page, "connected again");
  await expect(alert).toHaveCount(0);
});

test("a browser without speech recognition says so instead of pretending to record", async ({ page }) => {
  await login(page, "uma");
  await openFolder(page);
  await page.evaluate(() => Object.assign(window, { SpeechRecognition: undefined, webkitSpeechRecognition: undefined }));
  await page.getByRole("button", { name: "New Recording" }).click();
  await page.getByLabel("Recording Title").fill(`Unsupported ${Date.now()}`);
  await page.getByRole("button", { name: "Start Transcribing" }).click();

  const alert = problem(page, "This browser can't transcribe speech");
  await expect(alert).toBeVisible();
  await expect(page.getByRole("button", { name: "Stop & Save" })).toBeDisabled();
  await alert.getByRole("button", { name: "Back to dashboard" }).click();
  await expect(page).toHaveURL("/");
});
