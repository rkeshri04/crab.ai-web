"use server";

import "server-only";
import { recordingStatusSchema } from "@/lib/dashboard";
import { createClient } from "@/lib/supabase/server";
import { joinTranscript } from "@/lib/transcript";
import {
  claimRecordingSchema,
  heartbeatSchema,
  recoverableRecordingsSchema,
  RESUME_INDEX_GAP,
  type RecoverableRecording,
} from "@/lib/validation";
import { getCurrentUser } from "@/server/auth";
import { loadChunks } from "@/server/chunks";
import { SIGNED_OUT, type ActionResult } from "./result";

/**
 * Keeping unfinished recordings safe. A recording's `updated_at` is its last
 * activity: a live recorder touches it every 30 s, and while it is recent only
 * the browser that wrote it may take the recording over.
 */

/** Longer than a heartbeat interval even when a hidden tab's timers are slowed to once a minute. */
const ACTIVE_WINDOW_MS = 120_000;

const activeSince = () => new Date(Date.now() - ACTIVE_WINDOW_MS).toISOString();

export interface RecordingClaim {
  title: string;
  language: string;
  /** The activity time the claim wrote. */
  activityAt: string;
  /** Where a resumed session continues. */
  firstChunkIndex: number;
  seconds: number;
  transcript: string;
}

/**
 * The caller's recordings in progress, plus any of `localIds` that are theirs.
 * Those in Trash are included, so text left in this browser still reaches them.
 */
export async function listRecoverableRecordings(input: unknown): Promise<ActionResult<RecoverableRecording[]>> {
  const user = await getCurrentUser();
  if (!user) return { error: SIGNED_OUT };

  const parsed = recoverableRecordingsSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid request." };
  const { localIds } = parsed.data;

  const supabase = await createClient();
  const filters = ["status.eq.recording"];
  if (localIds.length > 0) filters.push(`id.in.(${localIds.join(",")})`);
  const { data, error } = await supabase
    .from("recordings")
    .select("id, title, created_at, status, duration, updated_at, deleted_at")
    .eq("user_id", user.id)
    .or(filters.join(","))
    .order("created_at", { ascending: false });
  if (error) {
    console.error("listRecoverableRecordings failed", error);
    return { error: "Couldn't check for unfinished recordings." };
  }

  const cutoff = Date.parse(activeSince());
  return {
    data: data.map((row) => ({
      id: row.id,
      title: row.title,
      createdAt: row.created_at,
      status: recordingStatusSchema.parse(row.status),
      duration: row.duration ?? 0,
      activityAt: row.updated_at,
      recentlyActive: Date.parse(row.updated_at) > cutoff,
      trashed: row.deleted_at !== null,
    })),
  };
}

/** From a live recorder: the recording is still going. */
export async function heartbeatRecording(input: unknown): Promise<ActionResult<{ activityAt: string }>> {
  const user = await getCurrentUser();
  if (!user) return { error: SIGNED_OUT };

  const parsed = heartbeatSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid recording." };

  const supabase = await createClient();
  // Setting the status, even unchanged, sets updated_at (database trigger).
  const { data, error } = await supabase
    .from("recordings")
    .update({ status: "recording" })
    .eq("id", parsed.data.recordingId)
    .eq("user_id", user.id)
    .eq("status", "recording")
    .select("updated_at")
    .maybeSingle();
  if (error) {
    console.error("heartbeatRecording failed", error);
    return { error: "Couldn't reach the recording." };
  }
  if (!data) return { error: "That recording is no longer in progress." };
  return { data: { activityAt: data.updated_at } };
}

/**
 * Before resuming or finishing an unfinished recording: takes it over, unless
 * it is in Trash or may still be live somewhere else. The check and the takeover are one
 * conditional update, so two callers can't both succeed.
 */
export async function claimRecording(input: unknown): Promise<ActionResult<RecordingClaim>> {
  const user = await getCurrentUser();
  if (!user) return { error: SIGNED_OUT };

  const parsed = claimRecordingSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid recording." };
  const { recordingId, knownActivityAt } = parsed.data;

  const supabase = await createClient();
  const failed = { error: "Couldn't open the recording. Try again." };

  const claimable = [`updated_at.lt."${activeSince()}"`];
  if (knownActivityAt) claimable.push(`updated_at.eq."${knownActivityAt}"`);
  const claim = await supabase
    .from("recordings")
    .update({ status: "recording" })
    .eq("id", recordingId)
    .eq("user_id", user.id)
    .eq("status", "recording")
    .is("deleted_at", null)
    .or(claimable.join(","))
    .select("title, language, updated_at")
    .maybeSingle();
  if (claim.error) {
    console.error("claimRecording failed", claim.error);
    return failed;
  }

  if (!claim.data) {
    const { data, error } = await supabase
      .from("recordings")
      .select("status, deleted_at")
      .eq("id", recordingId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (error) {
      console.error("claimRecording: recording lookup failed", error);
      return failed;
    }
    if (!data) return { error: "That recording no longer exists." };
    if (data.deleted_at) return { error: "That recording is in Trash. Restore it first." };
    if (data.status !== "recording") return { error: "That recording has already been saved." };
    return { error: "That recording is still active in another tab or device. Try again in a few minutes." };
  }

  const chunks = await loadChunks(supabase, recordingId);
  if (chunks.error) {
    console.error("claimRecording: loading chunks failed", chunks.error);
    return failed;
  }
  const lastIndex = chunks.data.at(-1)?.chunk_index;
  return {
    data: {
      title: claim.data.title,
      language: claim.data.language,
      activityAt: claim.data.updated_at,
      firstChunkIndex: lastIndex === undefined ? RESUME_INDEX_GAP : lastIndex + 1 + RESUME_INDEX_GAP,
      seconds: chunks.data.reduce((latest, chunk) => Math.max(latest, chunk.end_time), 0),
      transcript: joinTranscript(chunks.data),
    },
  };
}
