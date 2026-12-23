import "server-only";
import { createClient } from "@/lib/supabase/server";
import { withoutTimes } from "@/lib/transcript";
import { AI_EMPTY_REPLY, SUMMARIZE_PROMPT } from "@/lib/validation";
import { askWorker } from "./ai";
import { consumeQuota } from "./quota";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * Cached summaries. A summary is generated once per saved transcript and read
 * from public.recording_ai afterwards, so "Summarize" costs nothing the second
 * time. Saving a recording again clears it (finalize_recording).
 */

/** Stores a finished summary. Returns false (and logs) if it couldn't be saved. */
export async function cacheSummary(supabase: Supabase, recordingId: string, summary: string): Promise<boolean> {
  const text = summary.trim();
  if (!text || text === AI_EMPTY_REPLY) return false;
  const { error } = await supabase.rpc("save_recording_summary", { p_recording_id: recordingId, p_summary: text });
  if (error) console.error("Failed to cache the summary", recordingId, error);
  return !error;
}

/**
 * Generates and stores the summary in the background after a recording is
 * saved, so the first click on Summarize is already instant. A recording in
 * Trash gets none (a device that was offline can still save one), nor does one
 * over the user's limit. Never throws: without a stored summary, a later click
 * on Summarize generates it.
 */
export async function pregenerateSummary(supabase: Supabase, userId: string, recordingId: string): Promise<void> {
  try {
    const recording = await supabase.from("recordings").select("id").eq("id", recordingId).is("deleted_at", null).maybeSingle();
    if (recording.error) throw recording.error;
    if (!recording.data) return;

    const { data, error } = await supabase
      .from("recording_ai")
      .select("timed_transcript, summary")
      .eq("recording_id", recordingId)
      .maybeSingle();
    if (error) throw error;
    const transcript = withoutTimes(data?.timed_transcript ?? "");
    if (!transcript || data?.summary) return;
    // With the limit used up, the recording simply has no summary yet.
    if (await consumeQuota(supabase, "summaries")) return;

    const result = await askWorker({ userId, recordingId, transcript, history: [], message: SUMMARIZE_PROMPT });
    if ("error" in result) {
      console.error("Summary pre-generation failed:", result.error);
      return;
    }
    await cacheSummary(supabase, recordingId, await new Response(result.stream).text());
  } catch (error) {
    console.error("Summary pre-generation failed", recordingId, error);
  }
}
