import { test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { UserKey } from "./data";

/**
 * Signed-in sessions, shared by all tests of a run. A user is signed in by the
 * first test that needs them and never again, as hosted Supabase rate-limits
 * sign-ins per IP. A run of one spec signs in only the users of that spec.
 */

const DIR = path.join(import.meta.dirname, "..", ".auth");
/** Longer than a sign-in takes, also when the dev server has to compile the page first. */
const SIGN_IN_MS = 60_000;

export type Session = Awaited<ReturnType<BrowserContext["storageState"]>>;

/** The seeding replaces the users, so sessions of an earlier run are worthless. */
export function clearSessions() {
  rmSync(DIR, { recursive: true, force: true });
  mkdirSync(DIR, { recursive: true });
}

/** Only one worker can create a directory, so whoever does signs the user in. */
function claim(lock: string) {
  try {
    mkdirSync(lock);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw error;
  }
}

/** In a browser context of its own, so the test's page starts as it does with a stored session. */
async function signInApart(browser: Browser, signIn: (page: Page) => Promise<void>) {
  const { baseURL, colorScheme, locale, timezoneId } = test.info().project.use;
  const context = await browser.newContext({ baseURL, colorScheme, locale, timezoneId, viewport: { width: 1440, height: 900 } });
  try {
    await signIn(await context.newPage());
    return await context.storageState();
  } finally {
    await context.close();
  }
}

/** The user's session: the stored one, or a new one made with `signIn`. */
export async function sessionOf(user: UserKey, browser: Browser, signIn: (page: Page) => Promise<void>): Promise<Session> {
  const file = path.join(DIR, `${user}.json`);
  const lock = path.join(DIR, `${user}.lock`);
  const stored = () => (existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Session) : null);
  const ready = stored();
  if (ready) return ready;

  // Signing in, or waiting for it, doesn't use up the test's own time.
  const info = test.info();
  const { timeout } = info;
  const start = Date.now();
  if (timeout) info.setTimeout(timeout + SIGN_IN_MS);
  try {
    // If the worker that was signing in fails, its test fails and the next one here tries.
    while (!claim(lock)) {
      const session = stored();
      if (session) return session;
      if (Date.now() - start > SIGN_IN_MS) throw new Error(`Nobody finished signing in ${user}.`);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    try {
      // It may have been stored between the last look and the claim.
      const session = stored() ?? (await signInApart(browser, signIn));
      // Renamed into place, so nobody reads half a file.
      writeFileSync(`${file}.tmp`, JSON.stringify(session));
      renameSync(`${file}.tmp`, file);
      return session;
    } finally {
      rmSync(lock, { recursive: true, force: true });
    }
  } finally {
    if (timeout) info.setTimeout(timeout + Date.now() - start);
  }
}
