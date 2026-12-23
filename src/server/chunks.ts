import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { joinTranscript, recentChunks } from "@/lib/transcript";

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

/** How many ids one request names: they go in its address, which can't be of any length. */
const IDS_PER_REQUEST = 100;

/** The marked moments of several recordings by recording id, earliest first; one without marks has no entry. */
export async function loadMarksByRecording(supabase: Supabase, recordingIds: readonly string[]) {
  const batches = Array.from({ length: Math.ceil(recordingIds.length / IDS_PER_REQUEST) }, (_, i) =>
    recordingIds.slice(i * IDS_PER_REQUEST, (i + 1) * IDS_PER_REQUEST),
  );
  const results = await Promise.all(
    batches.map((ids) =>
      allRows((from, to) =>
        supabase
          .from("recording_marks")
          .select("recording_id, at_seconds", { count: "exact" })
          .in("recording_id", ids)
          .order("recording_id", { ascending: true })
          .order("at_seconds", { ascending: true })
          .range(from, to),
      ),
    ),
  );

  const marks = new Map<string, number[]>();
  for (const { data, error } of results) {
    if (error) return { data: null, error };
    for (const { recording_id, at_seconds } of data ?? []) {
      const own = marks.get(recording_id);
      if (own) own.push(at_seconds);
      else marks.set(recording_id, [at_seconds]);
    }
  }
  return { data: marks, error: null };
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
  return raw ? filterWords(supabase, raw) : null;
}

/** Far more chunks than the longest catch-up needs: one is written about every 5 seconds. */
const MAX_RECENT_CHUNKS = 500;

/** The last `seconds` of speech in a recording as the AI may see it; blank when there is none. Throws. */
export async function filterRecentChunks(supabase: Supabase, recordingId: string, seconds: number): Promise<string> {
  const { data, error } = await supabase
    .from("chunks")
    .select("transcript, start_time, end_time")
    .eq("recording_id", recordingId)
    .order("chunk_index", { ascending: false })
    .limit(MAX_RECENT_CHUNKS);
  if (error) throw new Error(`Failed to load transcript chunks: ${error.message}`);
  const raw = joinTranscript(recentChunks(data.reverse(), seconds));
  return raw && filterWords(supabase, raw);
}

async function filterWords(supabase: Supabase, text: string): Promise<string> {
  const { data, error } = await supabase.rpc("filter_inappropriate_words", { p_text: text });
  if (error) throw new Error(`Profanity filter failed: ${error.message}`);
  return data ?? "";
}
