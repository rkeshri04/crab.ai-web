"use server";

import "server-only";
import { isOwnEmail } from "@/lib/account";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/database.types";
import { deletedRecordingsSchema } from "@/lib/trash";
import { defaultLanguageSchema, deleteAccountSchema, displayNameSchema } from "@/lib/validation";
import { authorize } from "./authorize";
import type { ActionResult } from "./result";

/** What settings change: the user's `profiles` row, and the account itself. */

const LANGUAGE_NOT_SAVED = "Couldn't save your default language. Try again.";
const NAME_NOT_SAVED = "Couldn't save your name. Try again.";
const EMAIL_MISMATCH = "That isn't the email address of this account.";
const ACCOUNT_NOT_DELETED = "Couldn't delete your account. Try again.";

type ProfileUpdate = Database["public"]["Tables"]["profiles"]["Update"];

/** Writes to the caller's own row; false if nothing was saved. */
async function updateProfile(userId: string, values: ProfileUpdate) {
  const supabase = await createClient();
  const { data, error } = await supabase.from("profiles").update(values).eq("id", userId).select("id").maybeSingle();

  // Without a row the update changes nothing and reports no error.
  if (error || !data) {
    console.error("Failed to update the profile", error ?? "no profile row");
    return false;
  }
  return true;
}

/** The language preselected for new recordings. Recordings already made keep theirs. */
export async function setDefaultLanguage(input: unknown): Promise<ActionResult<null>> {
  const auth = await authorize(defaultLanguageSchema, input);
  if (auth.error !== undefined) return { error: auth.error };

  const saved = await updateProfile(auth.user.id, { default_language: auth.input.language });
  return saved ? { data: null } : { error: LANGUAGE_NOT_SAVED };
}

/** The name the app shows. Returns it as saved (trimmed); empty clears it. */
export async function setDisplayName(input: unknown): Promise<ActionResult<{ fullName: string }>> {
  const auth = await authorize(displayNameSchema, input);
  if (auth.error !== undefined) return { error: auth.error };

  const fullName = auth.input.name;
  const saved = await updateProfile(auth.user.id, { full_name: fullName });
  return saved ? { data: { fullName } } : { error: NAME_NOT_SAVED };
}

/**
 * Deletes the caller's account and everything in it, for good. Returns the ids
 * of the recordings that went, so the browser can drop its copies of them.
 */
export async function deleteAccount(input: unknown): Promise<ActionResult<{ recordingIds: string[] }>> {
  const auth = await authorize(deleteAccountSchema, input);
  if (auth.error !== undefined) return { error: auth.error };
  // The dialog checks this too; here it holds for any other caller of the action.
  if (!isOwnEmail(auth.input.email, auth.user.email)) return { error: EMAIL_MISMATCH };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("delete_my_account");
  if (error) {
    console.error("Failed to delete the account", error);
    return { error: ACCOUNT_NOT_DELETED };
  }

  // The account is gone either way, so an odd answer isn't reported as a failure.
  const ids = deletedRecordingsSchema.safeParse(data);
  if (!ids.success) console.error("delete_my_account returned an unexpected shape", ids.error);
  return { data: { recordingIds: ids.data ?? [] } };
}
