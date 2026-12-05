import { z } from "zod";
import { TRASH_DAYS } from "@/lib/validation";

/**
 * Shapes of the Trash RPCs, which return untyped JSON and so are parsed instead
 * of cast, and how long an entry has left.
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
