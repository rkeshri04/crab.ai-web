import type { Route } from "next";
import { z } from "zod";
import { folderOfRecording, pathLabel, pathTo, type FolderContents, type FolderTree } from "@/lib/folder-tree";
import { folderHref, folderIdFromPath, recordingIdFromPath } from "@/lib/routes";
import { TRASH_DAYS } from "@/lib/validation";

/**
 * Trash: the shapes of its RPCs, whose results are parsed instead of cast, and
 * what the app says about deleting, restoring and the time an entry has left.
 */

/** One entry of `get_trash()`: an item the user deleted, standing for everything that went with it. */
const trashEntrySchema = z.object({
  kind: z.enum(["folder", "recording"]),
  id: z.string(),
  name: z.string(),
  deleted_at: z.string(),
  /** Names of the folders it was in, from the top; empty for Home. */
  path: z.array(z.string()),
  /** Subfolders that went with it. */
  folder_count: z.number().int(),
  /** Recordings that went with it. */
  recording_count: z.number().int(),
});

export const trashSchema = z.array(trashEntrySchema);
export type TrashEntry = z.infer<typeof trashEntrySchema>;

/** What `restore_from_trash()` returns. */
export const restoreResultSchema = z.object({
  /** The folder the item landed in; null is Home. */
  folder_id: z.string().nullable(),
  /** Its name now: a folder gets a suffix if its old one has been taken. */
  name: z.string(),
});

/** What `delete_forever()` and `empty_trash()` return: the recordings they deleted. */
export const deletedRecordingsSchema = z.array(z.string());

const DAY_MS = 86_400_000;

/**
 * Whole days before an entry is deleted for good, counting a started day as one.
 * 0 means it is due: the cleanup runs once a day, so it can still be listed.
 */
export function trashDaysLeft(deletedAt: string, now: Date = new Date()): number {
  const remaining = Date.parse(deletedAt) + TRASH_DAYS * DAY_MS - now.getTime();
  // The upper bound covers a viewer's clock that runs behind the database's.
  return Math.min(TRASH_DAYS, Math.max(0, Math.ceil(remaining / DAY_MS)));
}

export function daysLeftLabel(days: number): string {
  if (days === 0) return "Due to be deleted";
  return `${days} ${days === 1 ? "day" : "days"} left`;
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** "a", "a and b" or "a, b and c". */
const listed = (parts: string[]) => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);

/** The counts as words, leaving out what there is none of; empty when there is nothing. */
function counted(counts: [number, string][]): string[] {
  return counts.filter(([count]) => count > 0).map(([count, word]) => plural(count, word));
}

const keptFor = `for ${TRASH_DAYS} days`;

/** What deleting a folder with these contents does. */
export function describeTrashingFolder({ folders, recordings }: FolderContents): string {
  const inside = counted([
    [folders, "subfolder"],
    [recordings, "recording"],
  ]);
  if (inside.length === 0) return `The folder is empty. It will move to Trash, and you can restore it ${keptFor}.`;
  return `${listed(inside)} will move to Trash with the folder. You can restore them ${keptFor}.`;
}

export const describeTrashingRecording = () => `It will move to Trash. You can restore it ${keptFor}.`;

const CANT_BE_UNDONE = "This can't be undone.";

/** What deleting one entry for good loses. */
export function describeLosingEntry({ kind, folder_count, recording_count }: TrashEntry): string {
  if (kind === "recording") return `The recording, its transcript and its AI chat will be deleted for good. ${CANT_BE_UNDONE}`;
  const inside = counted([
    [folder_count, "subfolder"],
    [recording_count, "recording"],
  ]);
  const what = inside.length === 0 ? "The empty folder" : `The folder, with ${listed(inside)},`;
  const transcripts = recording_count > 0 ? " Their transcripts and AI chats go with them." : "";
  return `${what} will be deleted for good.${transcripts} ${CANT_BE_UNDONE}`;
}

/** What emptying Trash loses: every folder and recording in it, whether an entry or inside one. */
export function describeEmptying(entries: readonly TrashEntry[]): string {
  let folders = 0;
  let recordings = 0;
  for (const entry of entries) {
    folders += entry.folder_count + (entry.kind === "folder" ? 1 : 0);
    recordings += entry.recording_count + (entry.kind === "recording" ? 1 : 0);
  }
  const all = counted([
    [folders, "folder"],
    [recordings, "recording"],
  ]);
  const transcripts = recordings > 0 ? ", with all transcripts and AI chats" : "";
  return `${listed(all)} will be deleted for good${transcripts}. ${CANT_BE_UNDONE}`;
}

/** Says where a restored entry went, and its new name if it needed one. `tree` should include the restore. */
export function describeRestore(previousName: string, restored: { folderId: string | null; name: string }, tree: FolderTree): string {
  const { folderId, name } = restored;
  // The data may not have been read again, for example when the connection dropped.
  const place = folderId !== null && !tree.byId.has(folderId) ? "its folder" : pathLabel(pathTo(tree, folderId));
  const renamed = name === previousName ? "" : ` as “${name}”`;
  return `Restored “${previousName}”${renamed} to ${place}.`;
}

/**
 * Where to go when deleting an item takes the open page with it: the folder the
 * item was in. Null when the page stays. `tree` and `recordings` are the data
 * from before the deletion.
 */
export function routeAfterTrashing(
  pathname: string,
  item: { kind: "folder" | "recording"; id: string },
  tree: FolderTree,
  recordings: readonly { id: string; folder_id?: string | null }[],
): Route | null {
  const openRecordingId = recordingIdFromPath(pathname);

  if (item.kind === "recording") {
    return openRecordingId === item.id ? folderHref(folderOfRecording(tree, recordings, item.id)) : null;
  }

  // The folder being looked at, or holding the recording being looked at.
  const openFolderId = openRecordingId ? folderOfRecording(tree, recordings, openRecordingId) : folderIdFromPath(pathname);
  if (!pathTo(tree, openFolderId).some(({ id }) => id === item.id)) return null;
  return folderHref(tree.byId.get(item.id)?.parent_id ?? null);
}
