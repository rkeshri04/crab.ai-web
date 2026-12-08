"use server";

import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/database.types";
import { defaultLanguageSchema, displayNameSchema } from "@/lib/validation";
import { authorize } from "./authorize";
import type { ActionResult } from "./result";

/** Settings kept in the user's `profiles` row. */

const LANGUAGE_NOT_SAVED = "Couldn't save your default language. Try again.";
const NAME_NOT_SAVED = "Couldn't save your name. Try again.";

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
