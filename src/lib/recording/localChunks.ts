import type { FinalChunk } from "@/lib/validation";
import type { LiveTranscribeSession } from "./handleLiveTranscribe";

/**
 * Stop & Save, step 1: writes any unsaved text to IndexedDB, then
 * reads this session's chunks back in order, shaped as `chunks` rows.
 */
export async function collectChunks(sessionId: string, liveSession: LiveTranscribeSession | null): Promise<FinalChunk[]> {
  await liveSession?.forceFlush?.();

  const { getChunksForRecording } = await import("./indexedDb");
  const chunks = await getChunksForRecording(sessionId);

  return chunks
    .sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0)) // deterministic order
    .map((c, index) => {
      const start = typeof c.startTime === "number" ? c.startTime : index * 30;
      const end = typeof c.endTime === "number" ? c.endTime : start + 30;
      return { chunk_index: index, transcript: c.text, start_time: start, end_time: end };
    });
}

/** Stop & Save, last step: IndexedDB is cleared only after the server has the data. */
export async function clearLocalSession(sessionId: string) {
  const { clearRecordingData } = await import("./indexedDb");
  await clearRecordingData(sessionId);
}
