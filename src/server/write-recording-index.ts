import "server-only";
import { embedBatches, indexPassages, passageRows } from "@/lib/recording-index";
import { isLectureRoutingDisabled } from "@/lib/flags";
import type { createClient } from "@/lib/supabase/server";
import { withoutTimes } from "@/lib/transcript";
import { askEmbedWorker } from "./ai";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * The index that lets a chat question find the lectures it is about: one vector
 * per passage of the lecture's transcript. It is written
 * once per saved recording, in the background after saving (as the summary is),
 * and for recordings saved earlier after a question across recordings.
 *
 * Writing an index is not counted against a usage limit: it happens once per
 * saved recording, so the number of recordings bounds it.
 *
 * A failure stores nothing and never reaches the caller, so a lecture is either
 * fully indexed or not indexed at all, and the chat ranks it last until a later
 * try works. Only ids and error codes are logged: errors can quote the lecture.
 */

/** Recordings tried after one question; the rest wait for the next. */
const BACKFILL_ATTEMPTS = 3;
/** How many unindexed recordings are looked at to find those attempts, so one that keeps failing can't block the others. */
const BACKFILL_WINDOW = 10;

export type IndexOutcome = "indexed" | "skipped" | "failed";

/** One vector per text, in order, or null (logged) when the worker can't give them all. */
async function embedAll(userId: string, texts: string[]): Promise<number[][] | null> {
  const vectors: number[][] = [];
  for (const batch of embedBatches(texts)) {
    const result = await askEmbedWorker({ userId, texts: batch });
    if ("error" in result) {
      console.error("Embedding failed:", result.error);
      return null;
    }
    vectors.push(...result.vectors);
  }
  return vectors;
}

/**
 * Writes the index of a saved recording, replacing any it has. "skipped" is
 * for a recording in Trash, without a filtered transcript, or already indexed,
 * and for any recording while routing is switched off.
 * Never throws.
 */
export async function indexRecording(supabase: Supabase, userId: string, recordingId: string): Promise<IndexOutcome> {
  if (isLectureRoutingDisabled(process.env.disable_lecture_routing)) return "skipped";
  try {
    const recording = await supabase.from("recordings").select("id").eq("id", recordingId).is("deleted_at", null).maybeSingle();
    if (recording.error) throw new Error(`Failed to load the recording: ${recording.error.code}`);
    if (!recording.data) return "skipped";

    const cache = await supabase.from("recording_ai").select("timed_transcript, indexed_at").eq("recording_id", recordingId).maybeSingle();
    if (cache.error) throw new Error(`Failed to load the transcript: ${cache.error.code}`);
    const transcript = withoutTimes(cache.data?.timed_transcript ?? "");
    if (!transcript || cache.data?.indexed_at) return "skipped";

    // A transcript too short to cut is saved with no passages, so it counts as indexed and isn't tried at every question.
    const passages = indexPassages(transcript);
    const vectors = passages.length > 0 ? await embedAll(userId, passages.map((p) => p.text)) : [];
    if (!vectors) return "failed";

    const saved = await supabase.rpc("save_recording_index", {
      p_recording_id: recordingId,
      p_passages: passageRows(passages, vectors),
    });
    if (saved.error) {
      console.error("save_recording_index failed", recordingId, saved.error.code);
      return "failed";
    }
    return "indexed";
  } catch (error) {
    console.error("Indexing failed", recordingId, error instanceof Error ? error.message : "unknown error");
    return "failed";
  }
}

/**
 * Indexes a few of the user's saved recordings that have no index, newest
 * first: the ones saved before indexing existed, and those whose index failed.
 * Run after a question across recordings, which is where an index pays off, so
 * a library fills in as it is used and no request has to index it all at once.
 * Never throws.
 */
export async function indexMissingRecordings(supabase: Supabase, userId: string): Promise<void> {
  if (isLectureRoutingDisabled(process.env.disable_lecture_routing)) return;
  try {
    const { data, error } = await supabase
      .from("recordings")
      .select("id, recording_ai!inner(indexed_at)")
      .eq("status", "ready")
      .is("deleted_at", null)
      .is("recording_ai.indexed_at", null)
      .not("recording_ai.timed_transcript", "is", null)
      .order("created_at", { ascending: false })
      .limit(BACKFILL_WINDOW);
    if (error) throw new Error(`Failed to list unindexed recordings: ${error.code}`);

    let attempts = 0;
    for (const { id } of data) {
      if (attempts >= BACKFILL_ATTEMPTS) break;
      if ((await indexRecording(supabase, userId, id)) !== "skipped") attempts++;
    }
  } catch (error) {
    console.error("Indexing earlier recordings failed", error instanceof Error ? error.message : "unknown error");
  }
}
