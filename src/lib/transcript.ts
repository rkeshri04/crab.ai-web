/** Chunks are only seconds long; this much speech reads as one paragraph. */
export const PARAGRAPH_SECONDS = 30;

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

/** The index of the paragraph being spoken at a time: the last one begun by then, or the first. -1 when there are none. */
export function paragraphAt(paragraphs: TranscriptParagraph[], atSeconds: number): number {
  const after = paragraphs.findIndex((paragraph) => paragraph.startTime > atSeconds);
  return after === -1 ? paragraphs.length - 1 : Math.max(after - 1, 0);
}

/**
 * The marked moments of each paragraph: those from its start up to the next
 * one's, with earlier ones going to the first. Marks must be in order.
 */
export function marksByParagraph(paragraphs: TranscriptParagraph[], marks: number[]): number[][] {
  const grouped = paragraphs.map((): number[] => []);
  let index = 0;
  for (const mark of marks) {
    while (index + 1 < paragraphs.length && paragraphs[index + 1].startTime <= mark) index++;
    grouped[index]?.push(mark);
  }
  return grouped;
}

/** A recording's transcript as plain text, from its chunks in order. */
export function joinTranscript(chunks: { transcript: string | null; start_time: number }[]): string {
  return transcriptParagraphs(chunks)
    .map((p) => p.text)
    .join("\n\n");
}

/**
 * The chunks holding the last `seconds` of speech. Counted back from the last
 * words, not from now, so a break in the lecture doesn't use the time up.
 */
export function recentChunks<Chunk extends { end_time: number }>(chunks: Chunk[], seconds: number): Chunk[] {
  const last = chunks.at(-1);
  return last ? chunks.filter((chunk) => chunk.end_time > last.end_time - seconds) : [];
}

/** The times, in seconds, at which the paragraphs of a timed transcript start. One the word filter broke is left out. */
export function paragraphTimes(timed: string): number[] {
  return Array.from(timed.matchAll(/\[(\d+):(\d{2})\]/g), ([, minutes, seconds]) => Number(minutes) * 60 + Number(seconds));
}

/**
 * The stored transcript (recording_ai.timed_transcript) as plain text. Must
 * remove what private.without_times() does. The digits are optional because the
 * word filter also runs over the times: a listed number turns [69:00] into [:00].
 */
export function withoutTimes(timed: string): string {
  return timed.replace(/\[\d*:\d*\] ?/g, "").trim();
}
