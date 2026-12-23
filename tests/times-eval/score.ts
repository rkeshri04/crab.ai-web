import { CITED, readCited, TIMED } from "@/lib/chat/citations";
import { formatDuration } from "@/lib/dashboard";
import { normalizeForMatch } from "@/lib/planner/quote";
import { paragraphAt } from "@/lib/transcript";
import type { Lecture as LibraryLecture } from "../routing-eval/cases";
import { spokenLecture, type AcrossQuestion } from "./across";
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

interface CitedTime {
  time: string;
  right: boolean;
  /** It is the time of a paragraph, as the prompt asks. One within a paragraph still leads there. */
  copied: boolean;
}

export interface Score extends Answers {
  question: string;
  /** Where the answer is: the lectures, and the times of their paragraphs. */
  places: string;
  times: CitedTime[];
  timedAnswered: boolean;
  plainAnswered: boolean;
}

const holds = (answer: string | null, words: readonly string[]) =>
  words.some((word) => normalizeForMatch(answer ?? "").includes(normalizeForMatch(word)));

/** Whether a time is right in a lecture whose answer is in the paragraphs `places`. */
function judgeTime(atSeconds: number, { paragraphs, seconds }: Lecture, places: readonly number[]) {
  const paragraph = paragraphAt(paragraphs, atSeconds);
  return {
    copied: paragraphs[paragraph]?.startTime === atSeconds,
    right: atSeconds <= seconds && places.some((place) => Math.abs(place - paragraph) <= 1),
  };
}

const describePlaces = (lecture: string, { paragraphs }: Lecture, places: readonly number[]) =>
  `${lecture} at ${places.map((place) => formatDuration(paragraphs[place].startTime)).join(", ")}`;

export function scoreAnswers(question: Question, lecture: Lecture, { timed, plain }: Answers): Score {
  const places = placesOf(question.match, lecture.paragraphs);
  const cited = [...(timed ?? "").matchAll(TIMED)].flatMap(([brackets]) => brackets.match(/\d+:\d+/g)!);
  const times = cited.map((time) => {
    const [minutes, seconds] = time.split(":").map(Number);
    return { time, ...judgeTime(minutes * 60 + seconds, lecture, places) };
  });
  return {
    question: question.question,
    timed,
    plain,
    places: describePlaces(question.lecture, lecture, places),
    times,
    timedAnswered: holds(timed?.replace(TIMED, "") ?? null, question.answer),
    plainAnswered: holds(plain, question.answer),
  };
}

/** The same across lectures, where `lectures` are those sent, by number. A time is right only in a lecture that holds the answer. */
export function scoreAcross(question: AcrossQuestion, lectures: ReadonlyMap<number, LibraryLecture>, { timed, plain }: Answers): Score {
  const byName = new Map([...lectures.values()].map((lecture) => [lecture.name, spokenLecture(lecture)]));
  const places = new Map(question.places.map(({ lecture, match }) => [lecture, placesOf(match, byName.get(lecture)!.paragraphs)]));
  const cited = [...(timed ?? "").matchAll(CITED)].flatMap(([brackets]) => readCited(brackets));

  const times = cited.flatMap(({ ref, atSeconds }): CitedTime[] => {
    if (atSeconds === null) return [];
    const name = lectures.get(ref)?.name;
    const time = `${name ?? `source ${ref}`} ${formatDuration(atSeconds)}`;
    return [name === undefined ? { time, right: false, copied: false } : { time, ...judgeTime(atSeconds, byName.get(name)!, places.get(name) ?? []) }];
  });
  return {
    question: question.question,
    timed,
    plain,
    places: [...places].map(([name, found]) => describePlaces(name, byName.get(name)!, found)).join("; "),
    times,
    timedAnswered: holds(timed?.replace(CITED, "") ?? null, question.answer),
    plainAnswered: holds(plain?.replace(CITED, "") ?? null, question.answer),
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

/** What is wrong with an answer that has times; empty when nothing is. */
function problemsOf({ timedAnswered, times }: Score): string[] {
  const wrong = times.filter((t) => !t.right).map((t) => t.time);
  return [
    !timedAnswered && "answer not found",
    times.length === 0 && "cites no time",
    wrong.length > 0 && `${wrong.length} of ${times.length} times wrong: ${wrong.join(", ")}`,
  ].filter((problem): problem is string => Boolean(problem));
}

/** One question's result, to show as soon as it is known. The run is judged over all of them. */
export function resultLine(score: Score): string {
  const problems = problemsOf(score);
  return problems.length === 0 ? `PASS ${score.question}` : `FAIL ${score.question} (${problems.join("; ")})`;
}

const quoted = (answer: string | null) => (answer ?? "(no answer)").replace(/^/gm, "> ");

/** Every question with both answers, those to look at first. */
export function buildReport(summary: string, scores: readonly Score[]): string {
  const fine = (s: Score) => problemsOf(s).length === 0;
  const sections = [...scores]
    .sort((a, b) => Number(fine(a)) - Number(fine(b)))
    .map((s) =>
      [
        `## ${fine(s) ? "" : "Check: "}${s.question}`,
        `Said in ${s.places}. Cited: ${s.times.map((t) => `${t.time}${t.right ? "" : " (wrong)"}${t.copied ? "" : " (not a time of the transcript)"}`).join(", ") || "nothing"}.`,
        `With times${s.timedAnswered ? "" : " (answer not found)"}:\n\n${quoted(s.timed)}`,
        `Without${s.plainAnswered ? "" : " (answer not found)"}:\n\n${quoted(s.plain)}`,
      ].join("\n\n"),
    );
  return `# Cited times evaluation\n\n${summary.replace(/\n/g, "  \n")}\n\n${sections.join("\n\n")}\n`;
}
