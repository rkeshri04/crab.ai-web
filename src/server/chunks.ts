import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { joinTranscript } from "@/lib/transcript";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** The API returns at most this many rows per request (Supabase's default). */
const PAGE_SIZE = 1_000;

/** Every row of a query, read page by page; `read` must count them all and keep one order. */
async function allRows<Row, Failure>(
  read: (from: number, to: number) => PromiseLike<{ data: Row[] | null; error: Failure | null; count: number | null }>,
) {
  const rows: Row[] = [];
  for (;;) {
    const { data, error, count } = await read(rows.length, rows.length + PAGE_SIZE - 1);
    // A read without an error always has rows; the casts tell callers so.
    if (error) return { data: null, error: error as Failure };
    const page = data as Row[];
    rows.push(...page);
    if (page.length === 0 || rows.length >= (count ?? 0)) return { data: rows, error: null };
  }
}

/** All of a recording's chunks in order; a long lecture has more than one page of them. */
export function loadChunks(supabase: Supabase, recordingId: string) {
  return allRows((from, to) =>
    supabase
      .from("chunks")
      .select("chunk_index, transcript, start_time, end_time", { count: "exact" })
      .eq("recording_id", recordingId)
      .order("chunk_index", { ascending: true })
      .range(from, to),
  );
}

/** A recording's marked moments, in seconds into it, earliest first. */
export async function loadMarks(supabase: Supabase, recordingId: string) {
  const { data, error } = await allRows((from, to) =>
    supabase
      .from("recording_marks")
      .select("at_seconds", { count: "exact" })
      .eq("recording_id", recordingId)
      .order("at_seconds", { ascending: true })
      .range(from, to),
  );
  return { data: data?.map((row) => row.at_seconds) ?? null, error };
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
