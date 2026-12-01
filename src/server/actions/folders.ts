"use server";

import "server-only";
import { createClient } from "@/lib/supabase/server";
import { folderNameSchema } from "@/lib/validation";
import { getCurrentUser } from "@/server/auth";
import { SIGNED_OUT, type ActionResult } from "./result";

/**
 * Creates a top-level folder for the signed-in user.
 *
 * Server Actions are public POST endpoints, so this checks the session and
 * validates its input itself; RLS (folders.user_id = auth.uid()) backs it up.
 */
export async function createFolder(name: unknown): Promise<ActionResult<{ id: string }>> {
  const user = await getCurrentUser();
  if (!user) return { error: SIGNED_OUT };

  const parsed = folderNameSchema.safeParse(name);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid folder name." };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("folders")
    .insert({ name: parsed.data, parent_id: null, user_id: user.id })
    .select("id")
    .single();

  if (error) {
    console.error("createFolder failed", error);
    return { error: "Couldn't create the folder. Try again." };
  }
  return { data: { id: data.id } };
}
