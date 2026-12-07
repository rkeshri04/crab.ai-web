import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { joinTranscript } from "@/lib/transcript";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** The API returns at most this many rows per request (Supabase's default). */
const PAGE_SIZE = 1_000;

/** All of a recording's chunks in order; a long lecture has more than one page of them. */
export async function loadChunks(supabase: Supabase, recordingId: string) {
  const chunks: { chunk_index: number; transcript: string | null; start_time: number; end_time: number }[] = [];
  for (;;) {
    const { data, error, count } = await supabase
      .from("chunks")
      .select("chunk_index, transcript, start_time, end_time", { count: "exact" })
      .eq("recording_id", recordingId)
      .order("chunk_index", { ascending: true })
      .range(chunks.length, chunks.length + PAGE_SIZE - 1);
    if (error) return { data: null, error };
    chunks.push(...data);
    if (data.length === 0 || chunks.length >= (count ?? 0)) return { data: chunks, error: null };
  }
}

/**
 * A transcript as the AI may see it, filtered from the chunks now. For when
 * there is no filtered copy in recording_ai (still recording, or too long to
 * filter at save time). Null when the recording has no text. Throws.
 */
export async function filterChunks(supabase: Supabase, recordingId: string): Promise<string | null> {
  const chunks = await loadChunks(supabase, recordingId);
  if (chunks.error) throw new Error(`Failed to load transcript chunks: ${chunks.error.message}`);
  const raw = joinTranscript(chunks.data ?? []);
  if (!raw) return null;

  const filtered = await supabase.rpc("filter_inappropriate_words", { p_text: raw });
  if (filtered.error) throw new Error(`Profanity filter failed: ${filtered.error.message}`);
  return filtered.data ?? "";
}
