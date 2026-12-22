"use server";

import "server-only";
import { matchSuggestions, type SuggestionMatch } from "@/lib/planner/suggestion";
import { PLANNER_ITEM_COLUMNS, toPlannerItems } from "@/lib/planner/view";
import { createClient } from "@/lib/supabase/server";
import {
  deletePlannerItemSchema,
  editPlannerItemSchema,
  newPlannerItemSchema,
  plannerDoneSchema,
  plannerMatchSchema,
  resolveProposalSchema,
  reviewPlannerItemSchema,
  scanRecordingSchema,
} from "@/lib/validation";
import { scanRecording } from "@/server/planner-scan";
import { authorize } from "./authorize";
import { FOLDER_GONE } from "./folder-errors";
import type { ActionResult } from "./result";

/**
 * Changes to the Planner. Users can add, edit and delete their own items, but
 * never what a lecture said (quote, link, proposal): a proposal is answered, and
 * a lecture scanned, through database functions.
 */

const ITEM_GONE = "That item is no longer in your Planner.";

/** Only the code is logged: a database error can quote a title. */
function plannerFailed(action: string, error: { code?: string }, fallback: string): { error: string } {
  console.error(`${action} failed`, error.code);
  // Rows are only ever written as their owner, so these mean the course's folder
  // isn't there: RLS rejects it, or the foreign key does.
  return { error: error.code === "42501" || error.code === "23503" ? FOLDER_GONE : fallback };
}

export async function addPlannerItem(input: unknown): Promise<ActionResult<{ id: string }>> {
  const auth = await authorize(newPlannerItemSchema, input);
  if (auth.error !== undefined) return { error: auth.error };
  const { type, title, dueDate, dueTime, notes, folderId } = auth.input;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("planner_items")
    .insert({ user_id: auth.user.id, type, title, due_date: dueDate, due_time: dueTime, notes, folder_id: folderId })
    .select("id")
    .single();

  if (error) return plannerFailed("addPlannerItem", error, "Couldn't add the item. Try again.");
  return { data: { id: data.id } };
}

/** The lecture an item of the caller was found in (null for none), or why it can't be had. */
async function findLecture(supabase: Awaited<ReturnType<typeof createClient>>, userId: string, itemId: string, failed: string) {
  const { data, error } = await supabase
    .from("planner_items")
    .select("recording_id")
    .eq("id", itemId)
    .eq("user_id", userId)
    .neq("status", "dismissed")
    .maybeSingle();
  if (error) return plannerFailed("findPlannerItem", error, failed);
  return data ? { recordingId: data.recording_id } : { error: ITEM_GONE };
}

/** Saves the user's values. The database confirms a suggestion that this changes. */
export async function editPlannerItem(input: unknown): Promise<ActionResult<null>> {
  const auth = await authorize(editPlannerItemSchema, input);
  if (auth.error !== undefined) return { error: auth.error };
  const { itemId, type, title, dueDate, dueTime, notes, folderId, done } = auth.input;

  const supabase = await createClient();
  const failed = "Couldn't save your changes. Try again.";
  const item = await findLecture(supabase, auth.user.id, itemId, failed);
  if ("error" in item) return { error: item.error };

  const { data, error } = await supabase
    .from("planner_items")
    .update({
      type,
      title,
      due_date: dueDate,
      due_time: dueTime,
      notes,
      // A found item's course is its lecture's folder.
      ...(item.recordingId ? {} : { folder_id: folderId }),
      ...(done === undefined ? {} : { done_at: done ? new Date().toISOString() : null }),
    })
    .eq("id", itemId)
    .eq("user_id", auth.user.id)
    .select("id")
    .maybeSingle();

  if (error) return plannerFailed("editPlannerItem", error, failed);
  return data ? { data: null } : { error: ITEM_GONE };
}

/** Confirms or dismisses a suggestion. */
export async function reviewPlannerItem(input: unknown): Promise<ActionResult<null>> {
  const auth = await authorize(reviewPlannerItemSchema, input);
  if (auth.error !== undefined) return { error: auth.error };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("planner_items")
    .update({ status: auth.input.status })
    .eq("id", auth.input.itemId)
    .eq("user_id", auth.user.id)
    .eq("status", "suggested")
    .select("id")
    .maybeSingle();

  if (error) return plannerFailed("reviewPlannerItem", error, "Couldn't save your answer. Try again.");
  return data ? { data: null } : { error: "That item is no longer waiting for review." };
}

export async function setPlannerItemDone(input: unknown): Promise<ActionResult<null>> {
  const auth = await authorize(plannerDoneSchema, input);
  if (auth.error !== undefined) return { error: auth.error };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("planner_items")
    .update({ done_at: auth.input.done ? new Date().toISOString() : null })
    .eq("id", auth.input.itemId)
    .eq("user_id", auth.user.id)
    .neq("status", "dismissed")
    .select("id")
    .maybeSingle();

  if (error) return plannerFailed("setPlannerItemDone", error, "Couldn't save that. Try again.");
  return data ? { data: null } : { error: ITEM_GONE };
}

/**
 * Removes an item. One found in a lecture is kept as dismissed instead: without
 * the row, the next lecture to mention it would suggest it again.
 */
export async function deletePlannerItem(input: unknown): Promise<ActionResult<null>> {
  const auth = await authorize(deletePlannerItemSchema, input);
  if (auth.error !== undefined) return { error: auth.error };
  const { itemId } = auth.input;

  const supabase = await createClient();
  const failed = "Couldn't delete the item. Try again.";
  const item = await findLecture(supabase, auth.user.id, itemId, failed);
  if ("error" in item) return { error: item.error };

  const items = supabase.from("planner_items");
  const change = item.recordingId ? items.update({ status: "dismissed" }) : items.delete();
  const { data, error } = await change.eq("id", itemId).eq("user_id", auth.user.id).select("id").maybeSingle();

  if (error) return plannerFailed("deletePlannerItem", error, failed);
  return data ? { data: null } : { error: ITEM_GONE };
}

export async function resolvePlannerProposal(input: unknown): Promise<ActionResult<null>> {
  const auth = await authorize(resolveProposalSchema, input);
  if (auth.error !== undefined) return { error: auth.error };

  const supabase = await createClient();
  const { error } = await supabase.rpc("resolve_planner_proposal", { p_item_id: auth.input.itemId, p_accept: auth.input.accept });

  if (error?.code === "P0002") return { error: "That proposed change is no longer there." };
  if (error) return plannerFailed("resolvePlannerProposal", error, "Couldn't save your answer. Try again.");
  return { data: null };
}

/**
 * For the items an answer in chat suggests: which of them the Planner already
 * shows, in the order asked. Only reads; adding is addPlannerItem.
 */
export async function findPlannerMatches(input: unknown): Promise<ActionResult<(SuggestionMatch | null)[]>> {
  const auth = await authorize(plannerMatchSchema, input);
  if (auth.error !== undefined) return { error: auth.error };
  const { suggestions } = auth.input;

  // Only an item due the same day, or as undated, can be the one suggested.
  const dates = [...new Set(suggestions.flatMap((s) => s.dueDate ?? []))];
  const sameDay = [
    dates.length > 0 && `due_date.in.(${dates.join(",")})`,
    suggestions.some((s) => s.dueDate === null) && "due_date.is.null",
  ].filter(Boolean);

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("planner_items")
    .select(PLANNER_ITEM_COLUMNS)
    .eq("user_id", auth.user.id)
    .neq("status", "dismissed")
    .or(sameDay.join(","));

  if (error) return plannerFailed("findPlannerMatches", error, "Couldn't check your Planner.");
  return { data: matchSuggestions(suggestions, toPlannerItems(data, [])) };
}

/** Checks one saved lecture, for those the scan after saving didn't finish. */
export async function checkLecture(input: unknown): Promise<ActionResult<null>> {
  const auth = await authorize(scanRecordingSchema, input);
  if (auth.error !== undefined) return { error: auth.error };

  const supabase = await createClient();
  const failure = await scanRecording(supabase, auth.user.id, auth.input.recordingId, auth.input.timeZone);
  return failure ?? { data: null };
}
