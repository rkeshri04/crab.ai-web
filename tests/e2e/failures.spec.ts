import { expect, test, type Page } from "@playwright/test";
import { failSpeech, lastWords, login, openFolder, recognizers, say } from "./support/app";
import { ids } from "./support/data";
import { startRecording, stopAndSave, stored } from "./support/recording";

/** The other ways text could be lost: the last words, a broken local store and failing speech recognition. */

const problem = (page: Page, title: string) => page.getByRole("alert").filter({ hasText: title });

test("words delivered while stopping are saved", async ({ page }) => {
  await login(page, "uma");
  const title = await startRecording(page, "Last words");
  await say(page, "and in conclusion", false);
  await lastWords(page, "and in conclusion thank you");
  await stopAndSave(page, ids.uma.folder);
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
    await stopAndSave(page, ids.uma.folder);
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
  await stopAndSave(page, ids.uma.folder);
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

test("speech recognition that stops responding is replaced, and the gap is shown", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "uma");
  const title = await startRecording(page, "Hung recognizer");
  // A microphone that keeps hearing someone talk, with the short dips of speech.
  await page.evaluate(() => {
    const mic = { open: 0 };
    const track = { stop: () => void mic.open--, addEventListener: () => {} };
    navigator.mediaDevices.getUserMedia = async () => {
      mic.open++;
      return { getTracks: () => [track] } as unknown as MediaStream;
    };
    let reads = 0;
    class TalkingContext {
      state = "running";
      createAnalyser = () => ({ fftSize: 32, getFloatTimeDomainData: (samples: Float32Array) => samples.fill(reads++ % 5 ? 0.2 : 0.002) });
      createMediaStreamSource = () => ({ connect: () => {} });
      resume = async () => {};
      close = async () => {};
    }
    Object.assign(window, { __mic: mic, AudioContext: TalkingContext });
  });
  await say(page, "then the recognizer", false);
  const before = await recognizers(page);
  await page.evaluate(() => (window as unknown as { __speech: { active: { onaudiostart(): void } } }).__speech.active.onaudiostart());

  // The page's clock stands still in tests, so it is moved on while the meter samples.
  let now = await page.evaluate(() => Date.now());
  const gap = page.getByRole("group", { name: "Part of this recording is missing" });
  await expect(async () => {
    await page.clock.setFixedTime((now += 500));
    await expect(gap).toBeVisible({ timeout: 250 });
  }).toPass({ intervals: [0], timeout: 30_000 });

  await expect.poll(() => recognizers(page)).toBe(before + 1);
  const lines = gap.getByRole("listitem");
  await expect(lines).toHaveText([/^About \d+ seconds at \d\d:\d\d: speech recognition stopped responding$/]);
  const announced = problem(page, "Part of this recording is missing");
  const announcement = await announced.innerText();

  // A second gap adds a line, but leaves what screen readers announced untouched.
  await page.clock.setFixedTime((now += 5 * 60_000));
  await expect(lines).toHaveText([/speech recognition stopped responding/, /the computer slept or the page was paused/]);
  expect(await announced.innerText()).toBe(announcement);

  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  // The list can be scrolled from the keyboard, and Dismiss is the next stop.
  await gap.getByRole("list", { name: "Missing parts" }).focus();
  await page.keyboard.press("Tab");
  await expect(gap.getByRole("button", { name: "Dismiss" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(gap).toHaveCount(0);

  await say(page, "carried on");
  await stopAndSave(page, ids.uma.folder);
  expect((await stored(title)).chunks.join(" ")).toMatch(/then the recognizer.*carried on/);
  expect(await page.evaluate(() => (window as unknown as { __mic: { open: number } }).__mic.open)).toBe(0);
});
