import { expect, test, type Page } from "@playwright/test";
import { prepare } from "./support/app";
import { PASSWORD } from "./support/data";
import { adminClient } from "./support/recording";

/*
 * Each test makes the account it deletes, so none of the seeded users is used
 * and a retry starts clean. Global setup removes any that are left (@e2e.test).
 */
async function newAccount() {
  const admin = adminClient();
  const email = `delete-${Date.now()}-${Math.floor(Math.random() * 1e6)}@e2e.test`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { full_name: "Dee Leaving" },
  });
  if (error) throw error;
  const id = data.user.id;
  const insert = (title: string, rest: { deleted_at?: string } = {}) =>
    admin.from("recordings").insert({ user_id: id, title, status: "ready", duration: 5, ...rest }).select("id").single().throwOnError();
  const kept = (await insert("Kept lecture")).data!.id;
  const trashed = (await insert("Thrown away")).data!.id;
  await admin.from("recordings").update({ deleted_at: new Date().toISOString(), deleted_with: trashed }).eq("id", trashed).throwOnError();
  return { id, email, recordingIds: [kept, trashed] };
}

async function signIn(page: Page, email: string) {
  await prepare(page);
  await page.goto("/");
  await page.getByPlaceholder("Email").fill(email);
  await page.getByPlaceholder("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Good morning, Dee" })).toBeVisible();
}

const accountExists = async (id: string) => !(await adminClient().auth.admin.getUserById(id)).error;

const opener = (page: Page) => page.getByRole("region", { name: "Your data" }).getByRole("button", { name: "Delete account" });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Delete account" });
const confirmation = (page: Page) => dialog(page).getByRole("textbox", { name: /to confirm$/ });
const submit = (page: Page) => dialog(page).getByRole("button", { name: "Delete account" });

/** Puts a transcript chunk and a mark of each recording where the recorder keeps them. */
function keepLocally(page: Page, recordingIds: string[]) {
  return page.evaluate(async (ids) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      // The app has made both stores by now.
      const request = indexedDB.open("crab_lecture_db");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(["transcript_chunks", "marks"], "readwrite");
      for (const recordingId of ids) {
        tx.objectStore("marks").put({ recordingId, atSeconds: 1 });
        tx.objectStore("transcript_chunks").put({ recordingId, chunkIndex: 0, text: "words", startTime: 0, endTime: 1, status: "synced" });
      }
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  }, recordingIds);
}

/** The recordings this browser still has something of in `store`. */
function localIds(page: Page, store: "transcript_chunks" | "marks") {
  return page.evaluate(
    (name) =>
      new Promise<string[]>((resolve, reject) => {
        const request = indexedDB.open("crab_lecture_db");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const keys = request.result.transaction(name).objectStore(name).getAllKeys();
          keys.onsuccess = () => {
            resolve((keys.result as [string, number][]).map(([id]) => id));
            request.result.close();
          };
        };
      }),
    store,
  );
}

test("deleting the account removes it, with this browser's copies, and signs out", async ({ page }) => {
  const account = await newAccount();
  await signIn(page, account.email);
  await page.goto("/settings");
  await page.waitForLoadState("networkidle");
  // One belongs to nobody here, as another account using this browser would.
  const someoneElses = "00000000-0000-4000-8000-00000000dead";
  await keepLocally(page, [...account.recordingIds, someoneElses]);

  await opener(page).click();
  await expect(dialog(page).getByRole("link", { name: "Export your transcripts and summaries" })).toHaveAttribute("href", /^\/api\/export\?timeZone=/);
  await expect(submit(page)).toBeDisabled();
  await confirmation(page).fill("someone@else.test");
  await expect(submit(page)).toBeDisabled();
  // Capitals don't matter.
  await confirmation(page).fill(account.email.toUpperCase());
  await submit(page).click();

  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
  await expect(page).toHaveURL("/");
  expect(await accountExists(account.id)).toBe(false);
  const { count } = await adminClient().from("recordings").select("id", { count: "exact", head: true }).eq("user_id", account.id).throwOnError();
  expect(count).toBe(0);
  expect(await localIds(page, "transcript_chunks")).toEqual([someoneElses]);
  expect(await localIds(page, "marks")).toEqual([someoneElses]);
  // The session is gone, not only the page.
  await page.goto("/settings");
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
});

test("a deletion that fails says why and keeps the account", async ({ page }) => {
  const account = await newAccount();
  await signIn(page, account.email);
  await page.goto("/settings");
  await page.route("**/settings", (route) => (route.request().method() === "POST" ? route.abort() : route.fallback()));
  await opener(page).click();
  await confirmation(page).fill(account.email);
  await submit(page).click();
  await expect(dialog(page).getByRole("alert")).toHaveText("Couldn't reach the server. Check your connection.");
  expect(await accountExists(account.id)).toBe(true);
});

test("the account is deleted by keyboard on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const account = await newAccount();
  await signIn(page, account.email);
  await page.goto("/settings");

  // Closing gives the focus back and forgets what was typed.
  await opener(page).focus();
  await page.keyboard.press("Enter");
  await confirmation(page).fill(account.email);
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
  await expect(opener(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(confirmation(page)).toHaveValue("");

  await confirmation(page).focus();
  await page.keyboard.type(account.email);
  await expect(submit(page)).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
  expect(await accountExists(account.id)).toBe(false);
});
