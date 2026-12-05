import "server-only";
import { FOLDER_TOO_DEEP } from "@/lib/validation";

/**
 * Turns the database's refusal of a folder change, of filing a recording in a
 * folder, or of a Trash action into the message the user sees.
 */

export const FOLDER_GONE = "That folder no longer exists.";
export const RECORDING_GONE = "That recording no longer exists.";

const MESSAGES = new Map([
  ["23505", "A folder with that name already exists here."], // folders_sibling_name_key
  ["CF001", "A folder can't be moved into itself."], // check_folder_parent
  ["CF002", FOLDER_TOO_DEEP], // check_folder_parent
  ["CF003", "A recording is still in progress. Stop it, or try again in a few minutes."], // trash_folder, trash_recording
  ["P0002", FOLDER_GONE], // the Trash functions, and the triggers that refuse a folder in Trash
  // The actions only ever write rows as their owner, so these two mean the
  // target folder isn't there (any more): RLS rejects it, or the foreign key
  // does if it is deleted while the write is in flight.
  ["42501", FOLDER_GONE],
  ["23503", FOLDER_GONE],
]);

/** Logs the error and returns the action result for it; `fallback` covers anything unexpected. */
export function folderWriteFailed(action: string, error: { code?: string }, fallback: string): { error: string } {
  console.error(`${action} failed`, error);
  return { error: MESSAGES.get(error.code ?? "") ?? fallback };
}
