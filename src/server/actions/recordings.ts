"use server";

import "server-only";
import { after } from "next/server";
import { quotaMessage } from "@/lib/limits";
import { createClient } from "@/lib/supabase/server";
import {
  addMarksSchema,
  appendChunksSchema,
  finalizeRecordingSchema,
  idSchema,
  moveRecordingSchema,
  newRecordingSchema,
  removeMarkSchema,
  type ChatMessage,
} from "@/lib/validation";
import { getCurrentUser } from "@/server/auth";
import { scanRecording } from "@/server/planner-scan";
import { loadConversation, loadTranscript, type RecordingTranscript } from "@/server/queries";
import { pregenerateSummary } from "@/server/summary";
import { indexRecording } from "@/server/write-recording-index";
import { authorize } from "./authorize";
import { FOLDER_GONE, folderWriteFailed, RECORDING_GONE } from "./folder-errors";
import { SIGNED_OUT, type ActionResult } from "./result";

/**
 * Creates a recording in the "recording" state, before the live session starts.
 *
 * Checks the session, validates the input, and confirms the target folder
 * belongs to the caller (RLS checks that too) and isn't in Trash, so a foreign
 * or deleted folder gets a clear message instead of a database error.
 */
export async function createRecording(input: unknown): Promise<ActionResult<{ id: string }>> {
  const user = await getCurrentUser();
  if (!user) return { error: SIGNED_OUT };

  const parsed = newRecordingSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid recording." };
  const { title, language, folderId } = parsed.data;

  const supabase = await createClient();

  if (folderId) {
    const { data: folder, error } = await supabase
      .from("folders")
      .select("id")
      .eq("id", folderId)
      .eq("user_id", user.id)
      .is("deleted_at", null)
      .maybeSingle();
    if (error) {
      console.error("createRecording: folder lookup failed", error);
      return { error: "Couldn't create the recording. Try again." };
    }
    if (!folder) return { error: FOLDER_GONE };
  }

  const { data, error } = await supabase
    .from("recordings")
    .insert({ user_id: user.id, title, language, status: "recording", folder_id: folderId })
    .select("id")
    .single();

  // The database counts new recordings against the user's plan.
  const limit = error && quotaMessage("recordings", error);
  if (limit) return { error: limit };
  // The folder can still be deleted or trashed between the lookup and the insert.
  if (error) return folderWriteFailed("createRecording", error, "Couldn't create the recording. Try again.");
  return { data: { id: data.id } };
}

/**
 * Reads a recording's AI conversation again after the page couldn't. An action
 * and not a refresh of the page, which would replace a transcript that did load
 * with an error if the database is still unreachable.
 */
export async function reloadConversation(recordingId: unknown): Promise<ActionResult<ChatMessage[]>> {
  const auth = await authorize(idSchema, recordingId);
  if (auth.error !== undefined) return { error: auth.error };

  const messages = await loadConversation(await createClient(), auth.input, auth.user.id);
  return messages ? { data: messages } : { error: "Couldn't load your conversation." };
}

/** Reads a recording's transcript and marks for the box a citation opens. */
export async function getTranscript(recordingId: unknown): Promise<ActionResult<RecordingTranscript>> {
  const auth = await authorize(idSchema, recordingId);
  if (auth.error !== undefined) return { error: auth.error };

  try {
    const transcript = await loadTranscript(await createClient(), auth.input, auth.user.id);
    return transcript ? { data: transcript } : { error: RECORDING_GONE };
  } catch (error) {
    console.error("getTranscript failed", auth.input, error);
    return { error: "Couldn't load the transcript." };
  }
}

/** Files a recording in another folder; null moves it to Home. */
export async function moveRecording(input: unknown): Promise<ActionResult<null>> {
  const user = await getCurrentUser();
  if (!user) return { error: SIGNED_OUT };

  const parsed = moveRecordingSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid recording." };
  const { recordingId, folderId } = parsed.data;

  const supabase = await createClient();
  // RLS only accepts a folder the caller owns.
  const { data, error } = await supabase
    .from("recordings")
    .update({ folder_id: folderId })
    .eq("id", recordingId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();

  if (error) return folderWriteFailed("moveRecording", error, "Couldn't move the recording. Try again.");
  return data ? { data: null } : { error: RECORDING_GONE };
}

/**
 * During the recording: stores transcript chunks and leaves the recording in
 * progress. Retrying is safe: chunks are upserted by chunk index.
 */
export async function appendChunks(input: unknown): Promise<ActionResult<null>> {
  const user = await getCurrentUser();
  if (!user) return { error: SIGNED_OUT };

  const parsed = appendChunksSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid transcript." };
  const { recordingId, chunks } = parsed.data;

  const supabase = await createClient();
  const failed = { error: "Couldn't upload the transcript." };

  // A saved recording is only changed by finalize_recording, which also rebuilds
  // its filtered transcript and summary.
  const { data: recording, error: lookupError } = await supabase
    .from("recordings")
    .select("status")
    .eq("id", recordingId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (lookupError) {
    console.error("appendChunks: recording lookup failed", lookupError);
    return failed;
  }
  if (!recording) return { error: RECORDING_GONE };
  if (recording.status !== "recording") return { error: "That recording has already been saved." };

  const { error } = await supabase.from("chunks").upsert(
    chunks.map((chunk) => ({ ...chunk, recording_id: recordingId })),
    { onConflict: "recording_id,chunk_index" },
  );
  if (error) {
    console.error("appendChunks failed", error);
    return failed;
  }
  return { data: null };
}

/**
 * Stop & Save: stores the chunks not uploaded yet and marks the recording
 * ready, in one transaction (finalize_recording RPC).
 * Retrying with the same chunks is safe: they're upserted by chunk index.
 */
export async function finalizeRecording(input: unknown): Promise<ActionResult<null>> {
  const user = await getCurrentUser();
  if (!user) return { error: SIGNED_OUT };

  const parsed = finalizeRecordingSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid recording." };
  const { recordingId, seconds, chunks, timeZone } = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.rpc("finalize_recording", {
    p_recording_id: recordingId,
    p_duration: seconds,
    p_chunks: chunks,
  });
  if (error) {
    console.error("finalizeRecording failed", error);
    return { error: error.code === "P0002" ? RECORDING_GONE : "Couldn't save the recording. Try again." };
  }
  // Summarize in the background so the first click on Summarize is instant.
  after(() => pregenerateSummary(supabase, user.id, recordingId));
  // The index a chat question finds the lecture by, in its own job like the others.
  after(() => indexRecording(supabase, user.id, recordingId));
  // Separately, so neither waits for the other. Without the user's time zone a
  // date could be a day off, so the lecture is left to be checked from the Planner.
  if (timeZone) after(() => scanRecording(supabase, user.id, recordingId, timeZone));
  return { data: null };
}

/**
 * Stores marked moments. Marks already there are left as they are, so retrying is
 * safe. Saved recordings and those in Trash take them too, so late marks aren't lost.
 */
export async function addMarks(input: unknown): Promise<ActionResult<null>> {
  const auth = await authorize(addMarksSchema, input);
  if (auth.error !== undefined) return { error: auth.error };
  const { recordingId, marks } = auth.input;

  const supabase = await createClient();
  // RLS only accepts a recording the caller owns.
  const { error } = await supabase.from("recording_marks").upsert(
    marks.map((atSeconds) => ({ recording_id: recordingId, at_seconds: atSeconds })),
    { onConflict: "recording_id,at_seconds", ignoreDuplicates: true },
  );
  if (error) {
    console.error("addMarks failed", error);
    // Refused by RLS: not the caller's, or deleted for good.
    return { error: error.code === "42501" ? RECORDING_GONE : "Couldn't save your marks." };
  }
  return { data: null };
}

/** Removes one mark. One that is already gone counts as removed. */
export async function removeMark(input: unknown): Promise<ActionResult<null>> {
  const auth = await authorize(removeMarkSchema, input);
  if (auth.error !== undefined) return { error: auth.error };
  const { recordingId, atSeconds } = auth.input;

  const supabase = await createClient();
  const { error } = await supabase.from("recording_marks").delete().eq("recording_id", recordingId).eq("at_seconds", atSeconds);
  if (error) {
    console.error("removeMark failed", error);
    return { error: "Couldn't remove the mark. Try again." };
  }
  return { data: null };
}
