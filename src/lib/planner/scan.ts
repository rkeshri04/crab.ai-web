import { splitForScan } from "./pieces";
import { mergeScanResults, readScanAnswer, type ScanResult } from "./result";

/**
 * One scan of a transcript. `ask` sends one piece to the model and returns its
 * answer, or null when it couldn't be had. A scan is all or nothing: with any
 * piece missing the result is null, so the recording is scanned again later
 * instead of being marked as checked.
 */
export async function scanTranscript(
  transcript: string,
  {
    lectureDate,
    upcomingCount,
    ask,
  }: { lectureDate: string; upcomingCount?: number; ask: (piece: string) => Promise<string | null> },
): Promise<ScanResult | null> {
  if (!transcript.trim()) return { items: [], hints: [] };

  const results: ScanResult[] = [];
  // One at a time: the worker limits how often a user may call it.
  for (const text of splitForScan(transcript)) {
    const answer = await ask(text);
    const result = answer === null ? null : readScanAnswer(answer, { text, lectureDate, upcomingCount });
    if (!result) return null;
    results.push(result);
  }
  return mergeScanResults(results);
}
