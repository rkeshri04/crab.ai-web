import { TIMED } from "@/lib/chat/citations";
import { formatDuration } from "@/lib/dashboard";
import { normalizeForMatch } from "@/lib/planner/quote";
import { paragraphAt } from "@/lib/transcript";
import { placesOf, type Lecture, type Question } from "./cases";

export const NEEDED = {
  /** Of the times cited, those within one paragraph of the right place. */
  right: 0.9,
  /** Of the answers, those that cite a time. All of these questions have one place in the lecture. */
  timed: 0.8,
  questions: 20,
};
/** Answers with times may be right this many times fewer than those without: the model doesn't answer the same way twice. */
const ALLOWED_WORSE = 1;

export interface Answers {
  /** Null when the model gave none. */
  timed: string | null;
  plain: string | null;
}

export interface Score extends Answers {
  question: Question;
  /** Where the answer is, as the times of its paragraphs. */
  places: string[];
  /** `copied`: it is the time of a paragraph, as the prompt asks. One within a paragraph still leads there. */
  times: { time: string; right: boolean; copied: boolean }[];
  timedAnswered: boolean;
  plainAnswered: boolean;
}

const holds = (answer: string | null, words: readonly string[]) =>
  words.some((word) => normalizeForMatch(answer ?? "").includes(normalizeForMatch(word)));

export function scoreAnswers(question: Question, { paragraphs, seconds }: Lecture, { timed, plain }: Answers): Score {
  const places = placesOf(question.match, paragraphs);
  const cited = [...(timed ?? "").matchAll(TIMED)].flatMap(([brackets]) => brackets.match(/\d+:\d+/g)!);
  const times = cited.map((time) => {
    const [minutes, rest] = time.split(":").map(Number);
    const atSeconds = minutes * 60 + rest;
    const paragraph = paragraphAt(paragraphs, atSeconds);
    const copied = paragraphs[paragraph]?.startTime === atSeconds;
    return { time, copied, right: atSeconds <= seconds && places.some((place) => Math.abs(place - paragraph) <= 1) };
  });
  return {
    question,
    timed,
    plain,
    places: places.map((place) => formatDuration(paragraphs[place].startTime)),
    times,
    timedAnswered: holds(timed?.replace(TIMED, "") ?? null, question.answer),
    plainAnswered: holds(plain, question.answer),
  };
}

export interface Verdict {
  passed: boolean;
  /** Shares from 0 to 1. */
  right: number;
  timed: number;
  /** Cited times that aren't in the transcript. */
  invented: number;
  timedAnswered: number;
  plainAnswered: number;
}

export function judge(scores: readonly Score[]): Verdict {
  const times = scores.flatMap((s) => s.times);
  const share = (part: number, whole: number) => (whole ? part / whole : 0);
  const count = (holdsFor: (score: Score) => boolean) => scores.filter(holdsFor).length;

  const right = share(times.filter((t) => t.right).length, times.length);
  const timed = share(count((s) => s.times.length > 0), scores.length);
  const timedAnswered = count((s) => s.timedAnswered);
  const plainAnswered = count((s) => s.plainAnswered);
  return {
    passed:
      scores.length >= NEEDED.questions && right >= NEEDED.right && timed >= NEEDED.timed && timedAnswered >= plainAnswered - ALLOWED_WORSE,
    right,
    timed,
    invented: times.filter((t) => !t.copied).length,
    timedAnswered,
    plainAnswered,
  };
}

const percent = (share: number) => `${Math.round(share * 100)}%`;

export const summaryLines = (verdict: Verdict, questions: number) =>
  [
    `Verdict: ${verdict.passed ? "PASS" : "FAIL"} (${questions} questions, needs ${NEEDED.questions})`,
    `Cited times that are right: ${percent(verdict.right)} (needs ${percent(NEEDED.right)})`,
    `Answers that cite a time: ${percent(verdict.timed)} (needs ${percent(NEEDED.timed)})`,
    `Cited times that aren't in the transcript: ${verdict.invented} (not scored)`,
    `Right answers: ${verdict.timedAnswered} with times, ${verdict.plainAnswered} without (at most ${ALLOWED_WORSE} fewer)`,
  ].join("\n");

const quoted = (answer: string | null) => (answer ?? "(no answer)").replace(/^/gm, "> ");

/** Every question with both answers, those to look at first. */
export function buildReport(summary: string, scores: readonly Score[]): string {
  const fine = (s: Score) => s.timedAnswered && s.times.length > 0 && s.times.every((t) => t.right);
  const sections = [...scores]
    .sort((a, b) => Number(fine(a)) - Number(fine(b)))
    .map((s) =>
      [
        `## ${fine(s) ? "" : "Check: "}${s.question.question}`,
        `${s.question.lecture}, said at ${s.places.join(", ")}. Cited: ${s.times.map((t) => `${t.time}${t.right ? "" : " (wrong)"}${t.copied ? "" : " (not a time of the transcript)"}`).join(", ") || "nothing"}.`,
        `With times${s.timedAnswered ? "" : " (answer not found)"}:\n\n${quoted(s.timed)}`,
        `Without${s.plainAnswered ? "" : " (answer not found)"}:\n\n${quoted(s.plain)}`,
      ].join("\n\n"),
    );
  return `# Cited times evaluation\n\n${summary.replace(/\n/g, "  \n")}\n\n${sections.join("\n\n")}\n`;
}
