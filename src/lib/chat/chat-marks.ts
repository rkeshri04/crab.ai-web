import { CHAT_MARKS_BUDGET, CUT_MARKER, SUMMARY_NOTE, weightedLength, type ChatSource } from "@/lib/chat/chat-context";
import { formatDuration } from "@/lib/dashboard";
import { PARAGRAPH_SECONDS, paragraphTimes } from "@/lib/transcript";

/**
 * The moments the student marked, as the AI is told about them: by the time of
 * the paragraph that holds each, written the way an answer cites it. Built from
 * the text that is sent, so every time listed is one the model can find there.
 */

/** The most places listed for one lecture. They fit CHAT_MARKS_BUDGET, so the newest lecture's marks always do. */
const MAX_PLACES = 500;
/** Room for the lines before the lectures. */
const HEADING_ROOM = 300;

export const MARKS_UNREAD = "The student's marks couldn't be read, so it isn't known whether there are any.";

/** The start of the paragraph that holds each mark, once each, and how many marks are in text that a cut left out. */
function placeMarks(text: string, marks: readonly number[]) {
  const [head, tail] = text.split(CUT_MARKER).map(paragraphTimes);
  const times = [...head, ...(tail ?? [])];
  // Only its first seconds are sure to belong to the last paragraph before the cut.
  const cutFrom = tail ? (head.at(-1) ?? -Infinity) + PARAGRAPH_SECONDS : Infinity;
  const cutTo = tail?.[0] ?? Infinity;

  const places = new Set<number>();
  let leftOut = 0;
  let next = 0;
  for (const mark of marks) {
    if (mark >= cutFrom && mark < cutTo) {
      leftOut++;
      continue;
    }
    while (next < times.length && times[next] <= mark) next++;
    places.add(times[Math.max(next - 1, 0)]);
  }
  return { places: [...places], leftOut };
}

/** One lecture's marks, which must be in order. */
function describeMarks(text: string, marks: readonly number[], cite: (time: string) => string): string {
  const list = (seconds: readonly number[], write: (time: string) => string) =>
    seconds
      .slice(0, MAX_PLACES)
      .map((s) => write(formatDuration(s)))
      .join(", ") + (seconds.length > MAX_PLACES ? " and later ones that aren't listed" : "");
  const count = `${marks.length} ${marks.length === 1 ? "mark" : "marks"}`;

  if (paragraphTimes(text).length === 0) {
    return `${count}, at ${list(marks, (time) => time)}. The text has no times, so which part of it was marked isn't known.`;
  }
  const { places, leftOut } = placeMarks(text, marks);
  const where = [
    places.length > 0 && `in the paragraphs at ${list(places, cite)}`,
    leftOut > 0 && `${leftOut} in or near the part that is left out`,
  ];
  return [count, ...where.filter(Boolean)].join(", ");
}

/** The marks of one recording for a question about it; null when they couldn't be read. */
export function recordingMarksText(transcript: string, marks: readonly number[] | null): string {
  if (!marks) return MARKS_UNREAD;
  if (marks.length === 0) return "No moments are marked in this recording.";
  return describeMarks(transcript, marks, (time) => `[${time}]`);
}

/**
 * The marks of the lectures whose text a question across recordings sends, a
 * line for each that has any. Over the budget the oldest lectures' go first.
 */
export function chatMarksText({
  sources,
  recordingIds,
  marks,
  leftOut,
}: {
  /** Oldest first, as they are sent. */
  sources: readonly ChatSource[];
  /** The recording each source's number stands for. */
  recordingIds: Readonly<Record<string, string>>;
  /** By recording id; null when they couldn't be read. */
  marks: ReadonlyMap<string, readonly number[]> | null;
  /** Covered lectures that aren't sent. */
  leftOut: number;
}): string {
  if (!marks) return MARKS_UNREAD;

  const isSummary = (source: ChatSource) => source.text.startsWith(SUMMARY_NOTE);
  const marked = sources.flatMap((source) => {
    const own = marks.get(recordingIds[source.ref]) ?? [];
    return own.length > 0 && !isSummary(source) ? [{ source, own }] : [];
  });

  const lines: string[] = [];
  let size = HEADING_ROOM;
  for (const { source, own } of [...marked].reverse()) {
    const line = `- Source ${source.ref}: ${describeMarks(source.text, own, (time) => `[${source.ref} @ ${time}]`)}`;
    size += weightedLength(line) + 1;
    if (size > CHAT_MARKS_BUDGET) break;
    lines.push(line);
  }

  const heading =
    marked.length === 0
      ? "No moments are marked in the sources given with their text."
      : lines.length < marked.length
        ? `Sources with marked moments: ${marked.length}. Only the newest ${lines.length} are listed.`
        : `Sources with marked moments: ${marked.length}.`;
  const unknown =
    (leftOut > 0 || sources.some(isSummary)) &&
    "Lectures given only as a summary, or only in the lecture list, may have marks that aren't listed here.";
  return [heading, unknown, ...lines.reverse()].filter(Boolean).join("\n");
}
