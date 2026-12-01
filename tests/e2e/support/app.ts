import { expect, type BrowserContext, type Page } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { FIXED_NOW, PASSWORD, users, type UserKey } from "./data";
import { AI_STUB_PORT } from "./env";

/**
 * Makes a page deterministic before it loads:
 *  - Date is frozen at FIXED_NOW (timers keep running), so the greeting and dates are stable;
 *  - Math.random is seeded (the Waveform uses it while rendering);
 *  - the Web Speech API is replaced by a controllable mock (see `say`).
 */
export async function prepare(page: Page) {
  await page.clock.setFixedTime(FIXED_NOW);
  await page.addInitScript(() => {
    // Seeded PRNG (mulberry32)
    let seed = 42;
    Math.random = () => {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    // Web Speech API mock: one active recognizer at a time, driven by window.__speech.say().
    type Result = { 0: { transcript: string; confidence: number }; length: 1; isFinal: boolean };
    class MockRecognition {
      lang = "en-US";
      continuous = false;
      interimResults = false;
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      results: Result[] = [];
      start() {
        (window as unknown as { __speech: { active: MockRecognition | null; langs: string[] } }).__speech.active = this;
        (window as unknown as { __speech: { langs: string[] } }).__speech.langs.push(this.lang);
      }
      stop() {
        const s = (window as unknown as { __speech: { active: MockRecognition | null } }).__speech;
        if (s.active === this) s.active = null;
        setTimeout(() => this.onend?.(), 0);
      }
      abort() {
        this.stop();
      }
    }
    const speech = {
      active: null as MockRecognition | null,
      langs: [] as string[],
      say(text: string, isFinal = true) {
        const rec = speech.active;
        if (!rec) throw new Error("No active speech recognizer");
        rec.results.push({ 0: { transcript: text, confidence: 1 }, length: 1, isFinal });
        rec.onresult?.({ results: rec.results, resultIndex: rec.results.length - 1 });
      },
    };
    Object.assign(window, { __speech: speech, SpeechRecognition: MockRecognition, webkitSpeechRecognition: MockRecognition });
  });
}

/** Simulates the user speaking into the microphone. */
export async function say(page: Page, text: string, isFinal = true) {
  await page.waitForFunction(() => (window as unknown as { __speech: { active: unknown } }).__speech.active !== null);
  await page.evaluate(([t, f]) => (window as unknown as { __speech: { say: (t: string, f: boolean) => void } }).__speech.say(t as string, f as boolean), [text, isFinal] as const);
}

const greeting = (user: UserKey) => `Good morning, ${users[user].fullName.split(" ")[0]}`;

/** What a signed-in user sees at "/": the dashboard greeting. */
export const signedInMarker = (page: Page, user: UserKey) => page.getByRole("heading", { name: greeting(user) });

/** Where tests/e2e/auth.setup.ts saves each user's signed-in session (gitignored). */
export const sessionFile = (user: UserKey) => path.join(import.meta.dirname, "..", ".auth", `${user}.json`);

/** Signs in through the landing page form, exactly as a user would. */
export async function loginViaForm(page: Page, user: UserKey) {
  await prepare(page);
  await page.goto("/");
  await page.getByPlaceholder("Email").fill(users[user].email);
  await page.getByPlaceholder("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(signedInMarker(page, user)).toBeVisible();
}

/**
 * Opens the app as a signed-in user. Reuses the session cookies saved by
 * auth.setup.ts, so a run doesn't hit Supabase's per-IP sign-in rate limit.
 * Falls back to the form.
 */
export async function login(page: Page, user: UserKey) {
  const file = sessionFile(user);
  if (!existsSync(file)) return loginViaForm(page, user);

  await prepare(page);
  const state = JSON.parse(readFileSync(file, "utf8")) as {
    cookies: Parameters<BrowserContext["addCookies"]>[0];
    origins: { origin: string; localStorage: { name: string; value: string }[] }[];
  };
  await page.context().addCookies(state.cookies);
  for (const { origin, localStorage: items } of state.origins) {
    await page.addInitScript(
      ([o, entries]) => {
        if (location.origin !== o) return;
        for (const { name, value } of entries as { name: string; value: string }[]) {
          if (window.localStorage.getItem(name) === null) window.localStorage.setItem(name, value);
        }
      },
      [origin, items] as const,
    );
  }
  await page.goto("/");
  await expect(signedInMarker(page, user)).toBeVisible();
}

const AI_STUB = `http://127.0.0.1:${AI_STUB_PORT}`;

export interface AiRequest {
  transcript: string;
  history: { role: string; message: string }[];
  message: string;
  /** The user id the server forwarded for rate limiting. */
  userId: string;
}

/**
 * Makes the AI backend answer `status` (and `reply` on success) and records what
 * reached it. Returns a function that reads the recorded requests.
 * The server calls the worker, so this configures the local stub (ai-stub.mjs).
 * It's shared by the whole run: specs that use it run serially.
 */
async function setAi(status: number, reply: string): Promise<() => Promise<AiRequest[]>> {
  const res = await fetch(`${AI_STUB}/__stub/config`, { method: "POST", body: JSON.stringify({ status, reply }) });
  if (!res.ok) throw new Error(`AI stub config failed: ${res.status}`);
  return async () => (await (await fetch(`${AI_STUB}/__stub/requests`)).json()) as AiRequest[];
}

/** The AI backend answers `reply`. */
export const stubAi = (reply: string) => setAi(200, reply);

/** The AI backend fails with `status`. */
export const failAi = (status: number) => setAi(status, "");

/**
 * Full-page screenshot compared against tests/e2e/__baseline__/<project>/<name>.png.
 * Waits for enter animations and resets scroll first so captures are deterministic.
 */
export async function shot(page: Page, name: string, mask = [] as ReturnType<Page["locator"]>[]) {
  // Let enter animations (dialogs sliding/fading in) finish first; infinite
  // ones (waveform, recording pulse) never finish and are excluded.
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .filter((a) => a.effect?.getTiming().iterations !== Infinity)
      .every((a) => a.playState === "finished"),
  );
  // Opening a dialog focuses its input, which can scroll the short mobile
  // viewport and shift fixed overlays in a full-page capture.
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page).toHaveScreenshot(`${name}.png`, { fullPage: true, mask });
}
