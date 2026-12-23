import "server-only";
import { quotaMessage } from "@/lib/limits";
import { localDate } from "@/lib/planner/dates";
import { matchScan, proposalSource, toExistingItems, upcomingItems, type PlannerRow } from "@/lib/planner/match";
import { scanTranscript } from "@/lib/planner/scan";
import type { createClient } from "@/lib/supabase/server";
import { withoutTimes } from "@/lib/transcript";
import { RECORDING_GONE } from "./actions/folder-errors";
import { askScanWorker } from "./ai";
import { filterChunks } from "./chunks";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * Scans one saved recording for the Planner: claim, read, ask the model, compare
 * with what the user has, store. A scan that fails releases its claim, so the
 * recording stays "not checked yet" and can be tried again at once.
 *
 * Only ids and error codes are logged: database errors can quote a title or a
 * sentence of the lecture in their details.
 */

const FAILED = "Couldn't check the lecture. Try again.";

/** Why claim_planner_scan() says no. */
const REFUSED: Record<string, string> = {
  P0002: RECORDING_GONE,
  PL001: "That recording isn't saved yet.",
  PL002: "That lecture has already been checked.",
  PL003: "That lecture is already being checked.",
};

/** finish_planner_scan() takes no more of each. */
const MAX_STORED = 200;
/** Existing items compared with a scan: what one API response holds. */
const MAX_COMPARED = 1_000;

/** Resolves with null when the scan is stored, otherwise with why not. Never throws. */
export async function scanRecording(
  supabase: Supabase,
  userId: string,
  recordingId: string,
  timeZone: string,
): Promise<{ error: string } | null> {
  try {
    const claim = await supabase.rpc("claim_planner_scan", { p_recording_id: recordingId });
    if (claim.error) {
      const refusal = REFUSED[claim.error.code] ?? quotaMessage("planner_scans", claim.error);
      if (refusal) return { error: refusal };
      console.error("claim_planner_scan failed", recordingId, claim.error.code);
      return { error: FAILED };
    }
  } catch (error) {
    console.error("Planner scan failed", recordingId, error instanceof Error ? error.message : "unknown error");
    return { error: FAILED };
  }

  try {
    const found = await findInLecture(supabase, userId, recordingId, timeZone);
    const { error } = await supabase.rpc("finish_planner_scan", { p_recording_id: recordingId, ...found });
    if (error) throw new Error(`finish_planner_scan failed: ${error.code}`);
    return null;
  } catch (error) {
    console.error("Planner scan failed", recordingId, error instanceof Error ? error.message : "unknown error");
    // Without items this only releases the claim.
    const released = await supabase.rpc("finish_planner_scan", { p_recording_id: recordingId });
    if (released.error) console.error("Releasing a Planner scan failed", recordingId, released.error.code);
    return { error: FAILED };
  }
}

/** What finish_planner_scan() should store for this recording. Throws. */
async function findInLecture(supabase: Supabase, userId: string, recordingId: string, timeZone: string) {
  const [recording, cache] = await Promise.all([
    supabase.from("recordings").select("created_at, folder_id").eq("id", recordingId).eq("user_id", userId).single(),
    supabase.from("recording_ai").select("timed_transcript").eq("recording_id", recordingId).maybeSingle(),
  ]);
  if (recording.error) throw new Error(`Failed to load the recording: ${recording.error.code}`);
  if (cache.error) throw new Error(`Failed to load the transcript: ${cache.error.code}`);

  const stored = cache.data?.timed_transcript;
  const transcript = stored != null ? withoutTimes(stored) : ((await filterChunks(supabase, recordingId)) ?? "");
  const { created_at: recordedAt, folder_id: folderId } = recording.data;
  const lectureDate = localDate(recordedAt, timeZone);

  const { existing, courses } = await loadExisting(supabase, userId, recordingId, lectureDate);
  const listed = upcomingItems(existing, folderId);
  const upcoming = listed.map((item) => ({
    type: item.type,
    title: item.title,
    course: (item.folderId && courses.get(item.folderId)) || "no course",
    date: item.dueDate,
  }));

  const result = await scanTranscript(transcript, {
    lectureDate,
    upcomingCount: listed.length,
    ask: async (text) => {
      const reply = await askScanWorker({ userId, recordingId, text, lectureDate, upcoming });
      return "error" in reply ? null : reply.answer;
    },
  });
  if (!result) throw new Error("The model gave no usable answer.");

  const { items, proposals } = matchScan(result.items, existing, listed, { recordingId, folderId, recordedAt });
  return {
    p_items: items.slice(0, MAX_STORED).map((item) => ({
      type: item.type,
      title: item.title,
      quote: item.quote,
      date_words: item.dateWords,
      due_date: item.dueDate,
      due_time: item.dueTime,
    })),
    p_hints: result.hints.slice(0, MAX_STORED).map(({ text, quote }) => ({ text, quote })),
    p_proposals: proposals.slice(0, MAX_STORED).map((proposal) => ({
      item_id: proposal.itemId,
      quote: proposal.quote,
      date_words: proposal.dateWords,
      due_date: proposal.dueDate,
      due_time: proposal.dueTime,
    })),
  };
}

/**
 * The items the lecture could be talking about again, soonest first: those not
 * yet due on its date, the undated, and its own from an earlier scan. Dismissed
 * ones too, so they stay dismissed.
 */
async function loadExisting(supabase: Supabase, userId: string, recordingId: string, lectureDate: string) {
  const [items, folders] = await Promise.all([
    supabase
      .from("planner_items")
      .select(
        "id, type, title, due_date, due_time, status, folder_id, recording_id, quote, proposed, created_at, recordings(folder_id, created_at, deleted_at)",
      )
      .eq("user_id", userId)
      .or(`due_date.gte.${lectureDate},due_date.is.null,recording_id.eq.${recordingId}`)
      .order("due_date", { ascending: true })
      .limit(MAX_COMPARED),
    supabase.from("folders").select("id, name").eq("user_id", userId),
  ]);
  if (items.error) throw new Error(`Failed to load Planner items: ${items.error.code}`);
  if (folders.error) throw new Error(`Failed to load folders: ${folders.error.code}`);

  const rows: PlannerRow[] = items.data;
  // A lecture older than one that already proposed a date mustn't replace that proposal.
  const proposing = [...new Set(rows.flatMap((row) => proposalSource(row.proposed) ?? []))];
  const proposedAt = new Map<string, string>();
  if (proposing.length > 0) {
    const { data, error } = await supabase.from("recordings").select("id, created_at").in("id", proposing);
    if (error) throw new Error(`Failed to load recordings: ${error.code}`);
    for (const { id, created_at } of data) proposedAt.set(id, created_at);
  }

  return {
    existing: toExistingItems(rows, recordingId, proposedAt),
    courses: new Map(folders.data.map((folder) => [folder.id, folder.name])),
  };
}
