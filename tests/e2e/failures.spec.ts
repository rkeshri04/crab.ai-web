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

test("speech lost to a failure leaves a notice, announced once", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "uma");
  await startRecording(page, "Lost to a failure");
  let now = await page.evaluate(() => Date.now());
  const fail = async () => {
    const before = await recognizers(page);
    await failSpeech(page, "network");
    // The page's clock stands still in tests. Both jumps together stay too short to look like sleep.
    await page.clock.setFixedTime((now += 5_000));
    await expect.poll(() => recognizers(page)).toBe(before + 1);
    await say(page, "connected again");
  };

  await fail();
  const gap = page.getByRole("group", { name: "Part of this recording may be missing" });
  const lines = gap.getByRole("listitem");
  await expect(lines).toHaveText([/^About 5 seconds at \d\d:\d\d: speech recognition wasn't available$/]);
  const announced = problem(page, "Part of this recording may be missing");
  const announcement = await announced.innerText();

  await fail();
  await expect(lines).toHaveCount(2);
  expect(await announced.innerText()).toBe(announcement);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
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
    class TalkingContext {
      state = "running";
      sampleRate = 48_000;
      createAnalyser = () => ({
        fftSize: 2048,
        getFloatTimeDomainData: (samples: Float32Array) => {
          // By time, not by reads: the wave reads far more often than speech is judged.
          const level = Math.floor(performance.now() / 200) % 5 ? 0.2 : 0.002;
          samples.forEach((_, i) => (samples[i] = level * Math.sin((2 * Math.PI * 150 * i) / 48_000)));
        },
      });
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
  const gap = page.getByRole("group", { name: /^Part of this recording (may be|is) missing$/ });
  const lines = gap.getByRole("listitem");
  const talkUntil = (count: number) =>
    expect(async () => {
      await page.clock.setFixedTime((now += 500));
      await expect(lines).toHaveCount(count, { timeout: 250 });
    }).toPass({ intervals: [0], timeout: 30_000 });
  await talkUntil(1);

  await expect.poll(() => recognizers(page)).toBe(before + 1);
  await expect(lines).toHaveText([/^About \d+ seconds at \d\d:\d\d: speech recognition stopped responding$/]);
  const announced = problem(page, "Part of this recording may be missing");
  const announcement = await announced.innerText();

  // Hanging again adds a line, but leaves what screen readers announced untouched.
  await talkUntil(2);
  expect(await announced.innerText()).toBe(announcement);

  // Sleep certainly loses speech, so the heading then says so.
  await page.clock.setFixedTime((now += 5 * 60_000));
  await expect(lines.last()).toContainText("the computer slept or the page was paused");
  await expect(problem(page, "Part of this recording is missing")).toBeVisible();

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

/** Gives the mock recognizer Chrome's on-device calls, with a pack that isn't installed yet. */
function offerOnDevice(page: Page) {
  return page.evaluate(() => {
    const pack = { state: "downloadable", installs: 0 };
    Object.assign((window as unknown as { SpeechRecognition: object }).SpeechRecognition, {
      available: async () => pack.state,
      install: async () => {
        pack.installs++;
        pack.state = "available";
        return true;
      },
    });
    Object.assign(window, { __pack: pack });
  });
}

const installs = (page: Page) => page.evaluate(() => (window as unknown as { __pack: { installs: number } }).__pack.installs);
const onDevice = (page: Page) =>
  page.evaluate(() => (window as unknown as { __speech: { active: { processLocally?: boolean } | null } }).__speech.active?.processLocally === true);

async function submitNewRecording(page: Page, title: string) {
  await page.getByRole("button", { name: "New Recording" }).click();
  await page.getByLabel("Recording Title").fill(title);
  await page.getByRole("button", { name: "Start Transcribing" }).click();
}

test("the language pack is offered before recording, and takes over when the speech service is lost", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "uma");
  await openFolder(page);
  await offerOnDevice(page);
  await submitNewRecording(page, `On device ${Date.now()}`);

  const offer = page.getByRole("dialog", { name: "Keep transcribing without internet?" });
  await expect(offer).toBeVisible();
  expect(await recognizers(page)).toBe(0);
  await offer.getByRole("button", { name: "Download" }).press("Enter");
  await expect(page.getByText("Listening...")).toBeVisible();
  expect(await installs(page)).toBe(1);

  const notice = page.getByRole("status").filter({ hasText: "this device is transcribing" });
  await expect(notice).toHaveCount(0);
  // Going offline is enough, with no error from the recognizer.
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await expect(notice).toBeVisible();
  await expect.poll(() => onDevice(page)).toBe(true);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(notice).toHaveCount(0);

  // So are repeated network errors while the browser believes it is online.
  await failSpeech(page, "network");
  await failSpeech(page, "network");
  await expect(notice).toBeVisible();
  await expect.poll(() => onDevice(page)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(notice).toHaveCount(0);
  await expect.poll(() => onDevice(page)).toBe(false);
});

test("a declined language pack isn't offered again", async ({ page }) => {
  await login(page, "uma");
  await openFolder(page);
  await offerOnDevice(page);
  await submitNewRecording(page, `Declined ${Date.now()}`);
  await page.getByRole("dialog", { name: "Keep transcribing without internet?" }).getByRole("button", { name: "No thanks" }).click();
  await expect(page.getByText("Listening...")).toBeVisible();

  await page.goto("/");
  await openFolder(page);
  await offerOnDevice(page);
  await submitNewRecording(page, `Not asked ${Date.now()}`);
  await expect(page.getByText("Listening...")).toBeVisible();
  expect(await installs(page)).toBe(0);
});
