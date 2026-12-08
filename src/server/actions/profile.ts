"use server";

import "server-only";
import { createClient } from "@/lib/supabase/server";
import { defaultLanguageSchema } from "@/lib/validation";
import { authorize } from "./authorize";
import type { ActionResult } from "./result";

/** Settings kept in the user's `profiles` row. */

const LANGUAGE_NOT_SAVED = "Couldn't save your default language. Try again.";

/** The language preselected for new recordings. Recordings already made keep theirs. */
export async function setDefaultLanguage(input: unknown): Promise<ActionResult<null>> {
  const auth = await authorize(defaultLanguageSchema, input);
  if (auth.error !== undefined) return { error: auth.error };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .update({ default_language: auth.input.language })
    .eq("id", auth.user.id)
    .select("id")
    .maybeSingle();

  // Without a row the update changes nothing and reports no error.
  if (error || !data) {
    console.error("setDefaultLanguage failed", error ?? "no profile row");
    return { error: LANGUAGE_NOT_SAVED };
  }
  return { data: null };
}
