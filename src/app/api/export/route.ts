import { exportEntries, exportFileName, exportHeader, exportSection, exportTimeZone, type ExportEntry } from "@/lib/export";
import { createClient } from "@/lib/supabase/server";
import { joinTranscript } from "@/lib/transcript";
import { errorReply } from "@/server/ai-request";
import { getCurrentUser } from "@/server/auth";
import { loadChunks, loadMarks } from "@/server/chunks";
import { loadDashboard } from "@/server/queries";

// The limit is for the whole response, and a large account is read recording by recording.
export const maxDuration = 300;

type Supabase = Awaited<ReturnType<typeof createClient>>;

async function readSection(supabase: Supabase, entry: ExportEntry, timeZone: string): Promise<string> {
  const { id } = entry.recording;
  const [chunks, marks, cache] = await Promise.all([
    loadChunks(supabase, id),
    loadMarks(supabase, id),
    supabase.from("recording_ai").select("summary").eq("recording_id", id).maybeSingle(),
  ]);
  if (chunks.error) throw chunks.error;
  if (marks.error) throw marks.error;
  if (cache.error) throw cache.error;
  const content = { transcript: joinTranscript(chunks.data), summary: cache.data?.summary ?? null, marks: marks.data ?? [] };
  return exportSection(entry, content, timeZone);
}

/**
 * GET /api/export?timeZone=… → the caller's recordings outside Trash as one
 * Markdown file | { error }
 *
 * Streamed, so a large account fits the response limit. Only stored summaries
 * are included: nothing is generated, so no usage is counted. A read that fails
 * part way breaks off the download, so a file with something missing never
 * looks complete.
 */
export async function GET(request: Request) {
  if (!(await getCurrentUser())) return errorReply("User not authenticated", 401);

  // The dashboard's list is exactly what is exported: the caller's folders and recordings outside Trash.
  const { data } = await loadDashboard();
  if (!data) return errorReply("Couldn't export your data. Try again.", 500);

  const supabase = await createClient();
  const timeZone = exportTimeZone(new URL(request.url).searchParams.get("timeZone"));
  const now = new Date();
  const entries = exportEntries(data);
  const encoder = new TextEncoder();
  let next = 0;

  // pull() runs as the browser takes the file, so only one recording is held at a time.
  const file = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(exportHeader(entries.length, now, timeZone)));
    },
    async pull(controller) {
      const entry = entries[next++];
      if (!entry) return controller.close();
      try {
        controller.enqueue(encoder.encode(await readSection(supabase, entry, timeZone)));
      } catch (error) {
        // Database errors can quote a lecture, so only the code is logged.
        console.error("Export failed", entry.recording.id, (error as { code?: string }).code);
        controller.error(new Error("Export failed"));
      }
    },
  });

  return new Response(file, {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": `attachment; filename="${exportFileName(now, timeZone)}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
