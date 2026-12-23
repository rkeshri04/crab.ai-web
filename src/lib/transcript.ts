/** Chunks are only seconds long; this much speech reads as one paragraph. */
const PARAGRAPH_SECONDS = 30;

/** Whether speech that began at `startTime` belongs below the paragraph begun at `paragraphStart`, if there is one. */
export function startsParagraph(startTime: number, paragraphStart: number | null) {
  return paragraphStart === null || startTime - paragraphStart >= PARAGRAPH_SECONDS;
}

export interface TranscriptParagraph {
  /** Seconds into the recording at which its first words were spoken. */
  startTime: number;
  text: string;
}

/** Group a recording's chunks, which must be in order, into timed paragraphs. */
export function transcriptParagraphs(chunks: { transcript: string | null; start_time: number }[]): TranscriptParagraph[] {
  const paragraphs: TranscriptParagraph[] = [];
  for (const { transcript, start_time } of chunks) {
    const text = transcript?.trim();
    if (!text) continue;
    const last = paragraphs.at(-1);
    if (!last || startsParagraph(start_time, last.startTime)) paragraphs.push({ startTime: start_time, text });
    else last.text += ` ${text}`;
  }
  return paragraphs;
}

/** A recording's transcript as plain text, from its chunks in order. */
export function joinTranscript(chunks: { transcript: string | null; start_time: number }[]): string {
  return transcriptParagraphs(chunks)
    .map((p) => p.text)
    .join("\n\n");
}
