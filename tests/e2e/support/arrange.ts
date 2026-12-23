import { expect, type Locator, type Page } from "@playwright/test";
import { formatDuration } from "@/lib/dashboard";
import { adminClient } from "./recording";

/** Arranging and operating folders and recordings, for the specs that change them. */

export const main = (page: Page) => page.getByRole("main");
export const sidebarOf = (page: Page) => page.getByRole("complementary");
export const folderCard = (page: Page, name: string) => main(page).getByRole("list", { name: "Folders" }).getByRole("link", { name });
export const recordingCard = (page: Page, title: string) => main(page).locator(".cursor-pointer", { hasText: title });
export const row = (scope: Locator, name: string) => scope.getByRole("link", { name, exact: true });
export const dots = (scope: Locator, name: string) => scope.getByRole("button", { name: `Actions for ${name}`, exact: true });
export const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });

/** Opens the dots in `scope` and picks an item from the menu. */
export async function choose(scope: Locator, name: string, item: "Rename" | "Move to…" | "Delete") {
  await dots(scope, name).click();
  await scope.page().getByRole("menuitem", { name: item, exact: true }).click();
}

/** Chooses Delete from an item's menu and confirms it. */
export async function remove(scope: Locator, name: string) {
  await choose(scope, name, "Delete");
  const dialog = scope.page().getByRole("dialog", { name: `Delete ${name}?` });
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

/** Arranges data for the owner of the folder or recording `anchorId`, with names no other test uses. */
export async function arrange(anchorId: string, anchorTable: "folders" | "recordings" = "folders") {
  const admin = adminClient();
  const anchor = await admin.from(anchorTable).select("user_id").eq("id", anchorId).single().throwOnError();
  const user_id = anchor.data!.user_id;
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  return {
    named: (name: string) => `${name} ${stamp}`,
    async folder(name: string, parent_id: string | null = null) {
      const { data } = await admin.from("folders").insert({ user_id, parent_id, name }).select("id").single().throwOnError();
      return data!.id;
    },
    async recording(title: string, folder_id: string | null, values: { status?: string; updated_at?: string; duration?: number } = {}) {
      const { data } = await admin
        .from("recordings")
        .insert({ user_id, folder_id, title, language: "en", status: "ready", duration: 60, ...values })
        .select("id")
        .single()
        .throwOnError();
      return data!.id;
    },
    /** Gives a recording a transcript. */
    async transcript(recordingId: string, text: string) {
      await admin.from("chunks").insert({ recording_id: recordingId, chunk_index: 0, transcript: text, start_time: 0, end_time: 30 }).throwOnError();
    },
    /** Gives a recording one paragraph for each start time, and the timed copy of them that the AI reads. */
    async paragraphs(recordingId: string, spoken: [startTime: number, text: string][]) {
      const chunks = spoken.map(([start_time, transcript], chunk_index) => ({ chunk_index, transcript, start_time, end_time: start_time + 5 }));
      await admin.from("chunks").insert(chunks.map((chunk) => ({ recording_id: recordingId, ...chunk }))).throwOnError();
      const timed_transcript = spoken.map(([startTime, text]) => `[${formatDuration(startTime)}] ${text}`).join(" ");
      await admin.from("recording_ai").upsert({ recording_id: recordingId, timed_transcript }).throwOnError();
    },
    /** Gives a recording a saved conversation, starting with a question. */
    async conversation(recordingId: string, messages: string[]) {
      const saved = messages.map((message, i) => ({ role: i % 2 ? "assistant" : "user", message }));
      await admin.from("ai_conversations").insert({ recording_id: recordingId, user_id, messages: saved }).throwOnError();
    },
    /** A saved chat holding `messages`, in order, starting with a question. */
    async chat(title: string, messages: string[] = []) {
      const { data } = await admin.from("chats").insert({ user_id, title }).select("id").single().throwOnError();
      if (messages.length) {
        const rows = messages.map((content, i) => ({ chat_id: data!.id, seq: i + 1, role: i % 2 ? "assistant" : "user", content }));
        await admin.from("chat_messages").insert(rows).throwOnError();
      }
      return data!.id;
    },
    /** Marks one item as deleted, as an entry of its own. */
    async trashed(table: "folders" | "recordings", id: string) {
      await admin.from(table).update({ deleted_at: new Date().toISOString(), deleted_with: id }).eq("id", id).throwOnError();
    },
  };
}

export const parentOfFolder = async (id: string) =>
  (await adminClient().from("folders").select("parent_id").eq("id", id).maybeSingle().throwOnError()).data?.parent_id;

export const folderOfRecording = async (id: string) =>
  (await adminClient().from("recordings").select("folder_id").eq("id", id).single().throwOnError()).data!.folder_id;

/** Whether a row is in Trash; undefined once it has been deleted for good. */
export async function isTrashed(table: "folders" | "recordings", id: string) {
  const { data } = await adminClient().from(table).select("deleted_at").eq("id", id).maybeSingle().throwOnError();
  return data ? data.deleted_at !== null : undefined;
}
