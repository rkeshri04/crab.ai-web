import { expect, type BrowserContext, type Page } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { FIXED_NOW, PASSWORD, users, type UserKey } from "./data";
import { AI_STUB_PORT } from "./env";

/**
 * Makes a page deterministic before it loads:
 *  - Date is frozen at FIXED_NOW (timers keep running), so the greeting and dates are stable;
 *  - Math.random is seeded, so anything random renders the same;
 *  - the Web Speech API is replaced by a controllable mock (see `say`);
 *  - so is the Screen Wake Lock API (see `wakeLocks`).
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
        setTimeout(() => {
          if (speech.lastWords && s.active === this) {
            speech.say(speech.lastWords);
            speech.lastWords = null;
          }
          if (s.active === this) s.active = null;
          this.onend?.();
        }, 50);
      }
      abort() {
        this.stop();
      }
    }
    const speech = {
      active: null as MockRecognition | null,
      langs: [] as string[],
      /** Delivered, as final, while the recognizer is stopping (see `lastWords`). */
      lastWords: null as string | null,
      fail(error: string) {
        const rec = speech.active;
        if (!rec) throw new Error("No active speech recognizer");
        speech.active = null;
        rec.onerror?.({ error });
        rec.onend?.();
      },
      say(text: string, isFinal = true) {
        const rec = speech.active;
        if (!rec) throw new Error("No active speech recognizer");
        if (rec.results.at(-1)?.isFinal === false) rec.results.pop(); // the final version replaces the interim one
        rec.results.push({ 0: { transcript: text, confidence: 1 }, length: 1, isFinal });
        rec.onresult?.({ results: rec.results, resultIndex: rec.results.length - 1 });
      },
    };
    Object.assign(window, { __speech: speech, SpeechRecognition: MockRecognition, webkitSpeechRecognition: MockRecognition });

    // Screen Wake Lock mock. A test sets window.__wakeMode ("deny" or "missing") before the page loads.
    class MockSentinel extends EventTarget {
      released = false;
      async release() {
        if (this.released) return;
        this.released = true;
        wake.held.delete(this);
        this.dispatchEvent(new Event("release"));
      }
    }
    const wake = { requests: 0, held: new Set<MockSentinel>() };
    const mode = () => (window as unknown as { __wakeMode?: "deny" | "missing" }).__wakeMode;
    const api = {
      async request() {
        wake.requests++;
        if (mode() === "deny") throw new DOMException("denied", "NotAllowedError");
        const sentinel = new MockSentinel();
        wake.held.add(sentinel);
        return sentinel;
      },
    };
    Object.defineProperty(navigator, "wakeLock", { configurable: true, get: () => (mode() === "missing" ? undefined : api) });
    Object.assign(window, { __wake: wake });
  });
}

/** Simulates the user speaking into the microphone. */
export async function say(page: Page, text: string, isFinal = true) {
  await page.waitForFunction(() => (window as unknown as { __speech: { active: unknown } }).__speech.active !== null);
  await page.evaluate(([t, f]) => (window as unknown as { __speech: { say: (t: string, f: boolean) => void } }).__speech.say(t as string, f as boolean), [text, isFinal] as const);
}

/** Words the recognizer only delivers once it is asked to stop. */
export function lastWords(page: Page, text: string) {
  return page.evaluate((t) => void ((window as unknown as { __speech: { lastWords: string } }).__speech.lastWords = t), text);
}

/** The recognizer reports an error and ends, as browsers do. */
export async function failSpeech(page: Page, error: string) {
  await page.waitForFunction(() => (window as unknown as { __speech: { active: unknown } }).__speech.active !== null);
  await page.evaluate((e) => (window as unknown as { __speech: { fail: (e: string) => void } }).__speech.fail(e), error);
}

/** How many recognizers the page has started. */
export const recognizers = (page: Page) => page.evaluate(() => (window as unknown as { __speech: { langs: string[] } }).__speech.langs.length);

/** How many wake locks the page asked for, and how many it holds now. */
export function wakeLocks(page: Page) {
  return page.evaluate(() => {
    const wake = (window as unknown as { __wake: { requests: number; held: Set<unknown> } }).__wake;
    return { requests: wake.requests, held: wake.held.size };
  });
}

/** Hides or shows the page as the browser would; hiding drops its wake locks. */
export async function setPageVisibility(page: Page, state: "visible" | "hidden") {
  await page.evaluate(async (next) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => next });
    if (next === "hidden") {
      const wake = (window as unknown as { __wake: { held: Set<{ release(): Promise<void> }> } }).__wake;
      for (const lock of [...wake.held]) await lock.release();
    }
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);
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

/** Opens a folder from its card on the page being shown (without a name: the only card there). */
export async function openFolder(page: Page, name?: string) {
  const card = page.getByRole("main").getByRole("list", { name: "Folders" }).getByRole("link", name ? { name } : {});
  const title = name ?? (await card.locator("[title]").innerText());
  await card.click();
  await expect(page.getByRole("heading", { level: 1, name: title, exact: true })).toBeVisible();
  // The loading state shows the same folder with its actions held back.
  await expect(page.getByRole("main").getByRole("button", { name: "New Folder" })).toBeEnabled();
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

/**
 * Planner scans, which run after every save, also answer with `found` from now
 * on. Give each entry a quote only its own lecture holds.
 */
export async function stubScanAi(found: { items?: object[]; hints?: object[] }) {
  const res = await fetch(`${AI_STUB}/__stub/scan/config`, { method: "POST", body: JSON.stringify(found) });
  if (!res.ok) throw new Error(`AI stub config failed: ${res.status}`);
}

/** The AI backend fails with `status`. */
export const failAi = (status: number) => setAi(status, "");

export interface ChatAiRequest {
  sources: { ref: number; title: string; text: string }[];
  catalog: string;
  planner: string;
  history: { role: string; message: string }[];
  message: string;
}

/**
 * The same for questions across recordings: the AI backend answers `status` (and
 * `reply` on success). With `hold`, it sends half the reply and waits for release().
 */
export async function stubChatAi({ reply = "", status = 200, hold = false }) {
  const post = async (action: string, body?: unknown) => {
    const res = await fetch(`${AI_STUB}/__stub/chat/${action}`, { method: "POST", body: JSON.stringify(body ?? {}) });
    if (!res.ok) throw new Error(`AI stub ${action} failed: ${res.status}`);
  };
  await post("config", { reply, status, hold });
  return {
    requests: async () => (await (await fetch(`${AI_STUB}/__stub/chat/requests`)).json()) as ChatAiRequest[],
    release: () => post("release"),
  };
}

/** What the AI stub's embeddings of a text of this length are: the same for every text of one length, and far apart for lengths a few characters apart. */
export const stubVector = (length: number) => `[${Array.from({ length: 1_024 }, (_, i) => Math.sin(i + length) / 10).join(",")}]`;

export interface IndexAiRequest {
  userId: string;
  embed?: { texts: string[] };
}

/** Makes the stub's embeddings fail with `status` until called again with 200. Indexing and ranking both share it. */
export async function stubIndexAi(status: number) {
  const res = await fetch(`${AI_STUB}/__stub/index/config`, { method: "POST", body: JSON.stringify({ status }) });
  if (!res.ok) throw new Error(`AI stub index config failed: ${res.status}`);
}

/** Embedding requests one user's questions and saves have sent so far. */
export async function indexRequests(userId: string) {
  const all = (await (await fetch(`${AI_STUB}/__stub/index/requests`)).json()) as IndexAiRequest[];
  return all.filter((r) => r.userId === userId);
}

/** The user's name at the foot of the sidebar. */
export const accountButton = (page: Page) => page.getByRole("button", { name: /^Account:/ });

export async function chooseFromAccountMenu(page: Page, item: "Settings" | "Usage" | "Sign out") {
  await accountButton(page).click();
  await page.getByRole("menuitem", { name: item }).click();
}

/**
 * Full-page screenshot compared against tests/e2e/__baseline__/<project>/<name>.png.
 * Waits for enter animations and resets scroll first so captures are deterministic.
 * `asShown` keeps the app as tall as the screen, for pages laid out against that
 * height (the chat), which growing the document would rearrange.
 */
export async function shot(page: Page, name: string, { mask = [] as ReturnType<Page["locator"]>[], asShown = false } = {}) {
  // Let enter animations (dialogs sliding/fading in) finish first; infinite
  // ones (recording pulse) never finish and are excluded.
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .filter((a) => a.effect?.getTiming().iterations !== Infinity)
      .every((a) => a.playState === "finished"),
  );
  // Opening a dialog focuses its input, which can scroll the short mobile
  // viewport and shift fixed overlays in a full-page capture.
  await page.evaluate(() => window.scrollTo(0, 0));
  // The signed-in app scrolls inside itself, which a full-page capture can't
  // see: let the document grow instead, so everything on the page is compared.
  const unlocked = asShown
    ? null
    : await page.addStyleTag({
        // The sidebar's own height is dropped too, so that it stretches with the page.
        content:
          "[data-app-shell] { height: auto !important; min-height: 100vh; overflow: visible !important; } [data-app-shell] > [data-sidebar-dock] { height: auto !important; } [data-sidebar-dock] > aside { height: auto !important; }",
      });
  await expect(page).toHaveScreenshot(`${name}.png`, { fullPage: true, mask });
  await unlocked?.evaluate((style) => (style as Element).remove());
}
