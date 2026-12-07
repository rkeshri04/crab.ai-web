import { createClient } from "@supabase/supabase-js";
import { expect, type Page, type Route } from "@playwright/test";
import type { Database } from "../../../src/lib/supabase/database.types";
import { folderIdFromPath } from "../../../src/lib/routes";
import { openFolder } from "./app";
import { resolveSupabase } from "./env";

/** Helpers for specs that follow a recording from the live session to the database. */

/** Bypasses RLS, to check and arrange what the database holds. */
export function adminClient() {
  const { url, secretKey } = resolveSupabase();
  return createClient<Database>(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** What the database holds for a recording. */
export async function stored(title: string) {
  const { data, error } = await adminClient()
    .from("recordings")
    .select("status, chunks(chunk_index, transcript)")
    .eq("title", title)
    .order("chunk_index", { referencedTable: "chunks" })
    .single();
  if (error) throw error;
  return { status: data.status, chunks: data.chunks.map((c) => `${c.chunk_index}:${c.transcript}`) };
}

/**
 * One user starts more recordings in a run than a day allows (limits.spec.ts is
 * where the limit itself is checked), so their count is cleared before each.
 */
async function resetRecordingCount(folderId: string | null) {
  if (!folderId) throw new Error("A recording is started from inside a folder.");
  const admin = adminClient();
  const { data } = await admin.from("folders").select("user_id").eq("id", folderId).single().throwOnError();
  await admin.from("usage").delete().eq("user_id", data!.user_id).eq("metric", "recordings").throwOnError();
}

/** Starts a recording. From "/" it first opens the user's only folder, as recordings are made inside one. */
export async function startRecording(page: Page, name: string) {
  if (new URL(page.url()).pathname === "/") await openFolder(page);
  await resetRecordingCount(folderIdFromPath(new URL(page.url()).pathname));
  const title = `${name} ${Date.now()}`;
  await page.getByRole("button", { name: "New Recording" }).click();
  await page.getByLabel("Recording Title").fill(title);
  await page.getByRole("button", { name: "Start Transcribing" }).click();
  await expect(page.getByText("Listening...")).toBeVisible();
  return title;
}

/** Stops the live session and saves it, which leads back to the recording's folder. */
export async function stopAndSave(page: Page, folderId: string) {
  await page.getByRole("button", { name: "Stop & Save" }).click();
  await page.getByRole("dialog", { name: "Stop recording?" }).getByRole("button", { name: "Stop & Save" }).click();
  await expect(page).toHaveURL(`/f/${folderId}`);
}

/** Server Actions called from the live session. "uploads" are the ones that send chunks during the recording. */
export async function interceptActions(page: Page, which: "all" | "uploads", handle: (route: Route) => Promise<void> | void) {
  await page.route("**/recording", async (route) => {
    const request = route.request();
    const isAction = request.method() === "POST" && "next-action" in request.headers();
    const body = request.postData() ?? "";
    const isUpload = body.includes('"chunks"') && !body.includes('"seconds"');
    if (!isAction || (which === "uploads" && !isUpload)) return route.fallback();
    await handle(route);
  });
}
