"use server";

import "server-only";
import type { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createFolderSchema, deleteFolderSchema, moveFolderSchema, renameFolderSchema } from "@/lib/validation";
import { getCurrentUser } from "@/server/auth";
import { FOLDER_GONE, folderWriteFailed } from "./folder-errors";
import { SIGNED_OUT, type ActionResult } from "./result";

/**
 * Folder changes. Server Actions are public POST endpoints, so each one checks
 * the session and validates its input itself; RLS backs that up, and the
 * database enforces the rules of the tree (unique sibling names, no cycles,
 * limited depth).
 */

/** The checks every action starts with: a signed-in user, then valid input. */
async function authorize<S extends z.ZodType>(schema: S, input: unknown) {
  const user = await getCurrentUser();
  if (!user) return { error: SIGNED_OUT };

  const parsed = schema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid folder." };
  return { user, input: parsed.data };
}

/** Creates a folder inside `parentId`, or at the top level when it is null. */
export async function createFolder(input: unknown): Promise<ActionResult<{ id: string }>> {
  const auth = await authorize(createFolderSchema, input);
  if (auth.error !== undefined) return { error: auth.error };
  const { name, parentId } = auth.input;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("folders")
    .insert({ name, parent_id: parentId, user_id: auth.user.id })
    .select("id")
    .single();

  if (error) return folderWriteFailed("createFolder", error, "Couldn't create the folder. Try again.");
  return { data: { id: data.id } };
}

export async function renameFolder(input: unknown): Promise<ActionResult<null>> {
  const auth = await authorize(renameFolderSchema, input);
  if (auth.error !== undefined) return { error: auth.error };
  const { folderId, name } = auth.input;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("folders")
    .update({ name })
    .eq("id", folderId)
    .eq("user_id", auth.user.id)
    .select("id")
    .maybeSingle();

  if (error) return folderWriteFailed("renameFolder", error, "Couldn't rename the folder. Try again.");
  return data ? { data: null } : { error: FOLDER_GONE };
}

/** Moves a folder, with everything in it, into `parentId` or to the top level (null). */
export async function moveFolder(input: unknown): Promise<ActionResult<null>> {
  const auth = await authorize(moveFolderSchema, input);
  if (auth.error !== undefined) return { error: auth.error };
  const { folderId, parentId } = auth.input;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("folders")
    .update({ parent_id: parentId })
    .eq("id", folderId)
    .eq("user_id", auth.user.id)
    .select("id")
    .maybeSingle();

  if (error) return folderWriteFailed("moveFolder", error, "Couldn't move the folder. Try again.");
  return data ? { data: null } : { error: FOLDER_GONE };
}

/** Deletes a folder and its subfolders. Their recordings move to the folder's parent. */
export async function deleteFolder(input: unknown): Promise<ActionResult<null>> {
  const auth = await authorize(deleteFolderSchema, input);
  if (auth.error !== undefined) return { error: auth.error };

  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_folder", { p_folder_id: auth.input.folderId });

  if (error) return folderWriteFailed("deleteFolder", error, "Couldn't delete the folder. Try again.");
  return { data: null };
}
