"use server";

import "server-only";
import { deletedRecordingsSchema, restoreResultSchema } from "@/lib/trash";
import { createClient } from "@/lib/supabase/server";
import { deleteFolderSchema, deleteForeverSchema, deleteRecordingSchema, restoreFromTrashSchema } from "@/lib/validation";
import { getCurrentUser } from "@/server/auth";
import { authorize } from "./authorize";
import { FOLDER_GONE, folderWriteFailed, RECORDING_GONE } from "./folder-errors";
import { SIGNED_OUT, type ActionResult } from "./result";

/**
 * Moving things to Trash, bringing them back and deleting them for good. Users
 * can't write the Trash columns, so each action calls a database function, which
 * works on the caller's own rows only and refuses while a recording is live.
 */

const ENTRY_GONE = "That item is no longer in Trash.";

/** Like folderWriteFailed, but "not found" (P0002) names whatever this action was looking for. */
function trashFailed(action: string, error: { code?: string }, gone: string, fallback: string): { error: string } {
  const failed = folderWriteFailed(action, error, fallback);
  return error.code === "P0002" ? { error: gone } : failed;
}

/** Moves a folder, with its subfolders and their recordings, to Trash. */
export async function trashFolder(input: unknown): Promise<ActionResult<null>> {
  const auth = await authorize(deleteFolderSchema, input);
  if (auth.error !== undefined) return { error: auth.error };

  const supabase = await createClient();
  const { error } = await supabase.rpc("trash_folder", { p_folder_id: auth.input.folderId });

  if (error) return trashFailed("trashFolder", error, FOLDER_GONE, "Couldn't delete the folder. Try again.");
  return { data: null };
}

export async function trashRecording(input: unknown): Promise<ActionResult<null>> {
  const auth = await authorize(deleteRecordingSchema, input);
  if (auth.error !== undefined) return { error: auth.error };

  const supabase = await createClient();
  const { error } = await supabase.rpc("trash_recording", { p_recording_id: auth.input.recordingId });

  if (error) return trashFailed("trashRecording", error, RECORDING_GONE, "Couldn't delete the recording. Try again.");
  return { data: null };
}

/**
 * Brings a Trash entry back. It may not land where it was, or keep its name, so
 * both are returned: `folderId` is where it is now (null is Home).
 */
export async function restoreFromTrash(input: unknown): Promise<ActionResult<{ folderId: string | null; name: string }>> {
  const auth = await authorize(restoreFromTrashSchema, input);
  if (auth.error !== undefined) return { error: auth.error };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("restore_from_trash", { p_id: auth.input.entryId });
  const failed = "Couldn't restore it. Try again.";
  if (error) return trashFailed("restoreFromTrash", error, ENTRY_GONE, failed);

  const restored = restoreResultSchema.safeParse(data);
  if (!restored.success) {
    console.error("restore_from_trash returned an unexpected shape", restored.error);
    return { error: failed };
  }
  return { data: { folderId: restored.data.folder_id, name: restored.data.name } };
}

/** The recordings that were deleted for good, so the browser can drop its copies of them. */
export type DeletedForGood = { recordingIds: string[] };

function deletedForGood(action: string, data: unknown): ActionResult<DeletedForGood> {
  const ids = deletedRecordingsSchema.safeParse(data);
  // The deletion has happened either way, so it isn't reported as a failure.
  // Copies left in a browser do no harm: recovery ignores unknown recordings.
  if (!ids.success) console.error(`${action}: the database returned an unexpected shape`, ids.error);
  return { data: { recordingIds: ids.data ?? [] } };
}

/** Deletes one Trash entry, and everything that went with it, for good. */
export async function deleteForever(input: unknown): Promise<ActionResult<DeletedForGood>> {
  const auth = await authorize(deleteForeverSchema, input);
  if (auth.error !== undefined) return { error: auth.error };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("delete_forever", { p_id: auth.input.entryId });

  if (error) return trashFailed("deleteForever", error, ENTRY_GONE, "Couldn't delete it. Try again.");
  return deletedForGood("deleteForever", data);
}

/** Deletes everything in the caller's Trash for good. */
export async function emptyTrash(): Promise<ActionResult<DeletedForGood>> {
  if (!(await getCurrentUser())) return { error: SIGNED_OUT };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("empty_trash");

  if (error) return folderWriteFailed("emptyTrash", error, "Couldn't empty the Trash. Try again.");
  return deletedForGood("emptyTrash", data);
}
