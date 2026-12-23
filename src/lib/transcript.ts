/** Chunks are only seconds long; this much speech reads as one paragraph. */
const PARAGRAPH_SECONDS = 30;

/** Whether speech that began at `startTime` belongs below the paragraph begun at `paragraphStart`, if there is one. */
export function startsParagraph(startTime: number, paragraphStart: number | null) {
  return paragraphStart === null || startTime - paragraphStart >= PARAGRAPH_SECONDS;
}

/** A recording's transcript from its chunks, which must be in order. */
export function joinTranscript(chunks: { transcript: string | null; start_time: number }[]): string {
  const paragraphs: string[][] = [];
  let paragraphStart: number | null = null;
  for (const { transcript, start_time } of chunks) {
    const text = transcript?.trim();
    if (!text) continue;
    if (startsParagraph(start_time, paragraphStart)) {
      paragraphs.push([]);
      paragraphStart = start_time;
    }
    paragraphs.at(-1)!.push(text);
  }
  return paragraphs.map((p) => p.join(" ")).join("\n\n");
}
