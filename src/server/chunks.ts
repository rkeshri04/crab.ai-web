import "server-only";
import type { createClient } from "@/lib/supabase/server";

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
