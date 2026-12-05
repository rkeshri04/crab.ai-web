/** Chunks are only seconds long; this much speech reads as one paragraph. */
const PARAGRAPH_SECONDS = 30;

/** A recording's transcript from its chunks, which must be in order. */
export function joinTranscript(chunks: { transcript: string | null; start_time: number }[]): string {
  const paragraphs: string[][] = [];
  let paragraphStart = 0;
  for (const { transcript, start_time } of chunks) {
    const text = transcript?.trim();
    if (!text) continue;
    if (paragraphs.length === 0 || start_time - paragraphStart >= PARAGRAPH_SECONDS) {
      paragraphs.push([]);
      paragraphStart = start_time;
    }
    paragraphs.at(-1)!.push(text);
  }
  return paragraphs.map((p) => p.join(" ")).join("\n\n");
}
