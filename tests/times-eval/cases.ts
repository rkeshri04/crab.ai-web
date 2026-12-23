import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { formatDuration } from "@/lib/dashboard";
import { normalizeForMatch } from "@/lib/planner/quote";
import { transcriptParagraphs, type TranscriptParagraph } from "@/lib/transcript";

/** Lectures with a time for each paragraph, and questions whose place in them is known. See README.md. */

export const words = z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]).transform((m) => [m].flat());

const questionsSchema = z
  .array(
    z.strictObject({
      lecture: z.string().regex(/^[\w-]+$/),
      question: z.string().min(1),
      /** Words of the transcript, as written there, any one of which is where the answer is. */
      match: words,
      /** Words, any one of which a right answer holds. */
      answer: words,
    }),
  )
  .min(1);

export type Question = z.infer<typeof questionsSchema>[number];

export interface Lecture {
  paragraphs: TranscriptParagraph[];
  /** Its length in seconds. */
  seconds: number;
}

/** About as much as the recorder puts in one chunk. */
const CHUNK_CHARS = 80;

/**
 * Gives a transcript without times the paragraphs a recording of it would have,
 * as if it had been spoken evenly over its length.
 */
export function spokenEvenly(transcript: string, seconds: number): TranscriptParagraph[] {
  const text = transcript.replace(/\s+/g, " ").trim();
  // Cut at a space where there is one: Japanese has none.
  const pieces = text.match(new RegExp(`.{1,${CHUNK_CHARS}}(?= |$)|.{1,${CHUNK_CHARS}}`, "gu")) ?? [];
  let said = 0;
  return transcriptParagraphs(
    pieces.map((piece) => {
      const start_time = Math.floor((said / text.length) * seconds);
      said += piece.length;
      return { transcript: piece, start_time };
    }),
  );
}

/** The transcript as recording_ai.timed_transcript holds it. */
export const timedText = (paragraphs: readonly TranscriptParagraph[]) =>
  paragraphs.map(({ startTime, text }) => `[${formatDuration(startTime)}] ${text}`).join(" ");

/** The paragraphs that hold any of the words, also where they run on from one into the next. */
export function placesOf(match: readonly string[], paragraphs: readonly TranscriptParagraph[]): number[] {
  const texts = paragraphs.map((p) => normalizeForMatch(p.text));
  const whole = texts.join("");
  const places = new Set<number>();
  for (const needle of match.map(normalizeForMatch).filter(Boolean)) {
    for (let from = whole.indexOf(needle); from !== -1; from = whole.indexOf(needle, from + 1)) {
      let start = 0;
      texts.forEach((text, index) => {
        if (start < from + needle.length && start + text.length > from) places.add(index);
        start += text.length;
      });
    }
  }
  return [...places].sort((a, b) => a - b);
}

/** Reads the questions of `casesDir` and their lectures from `libraryDir`, and refuses questions whose place isn't in the lecture. */
export function readCases(casesDir: string, libraryDir: string): { questions: Question[]; lectures: Map<string, Lecture> } {
  const file = path.join(casesDir, "questions.json");
  if (!existsSync(file)) throw new Error(`No questions.json in ${casesDir}. See tests/times-eval/README.md.`);
  const questions = questionsSchema.parse(JSON.parse(readFileSync(file, "utf8")));

  const lectures = new Map<string, Lecture>();
  for (const { lecture, question, match } of questions) {
    if (!lectures.has(lecture)) {
      const read = (suffix: string) => readFileSync(path.join(libraryDir, `${lecture}${suffix}`), "utf8");
      const { minutes } = z.object({ minutes: z.number().positive().default(60) }).parse(JSON.parse(read(".json")));
      const seconds = minutes * 60;
      lectures.set(lecture, { paragraphs: spokenEvenly(read(".txt"), seconds), seconds });
    }
    if (placesOf(match, lectures.get(lecture)!.paragraphs).length === 0) {
      throw new Error(`"${question}": none of ${JSON.stringify(match)} is in ${lecture}.txt.`);
    }
  }
  return { questions, lectures };
}
