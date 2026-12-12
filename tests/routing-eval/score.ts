import { weightedLength } from "@/lib/chat-context";
import { normalizeForMatch } from "@/lib/planner/quote";
import type { Lecture, Question } from "./cases";
import type { Sent } from "./strategies";

/** Whether what a strategy sent holds each question's answer. */

export interface LectureScore {
  lecture: string;
  how: Sent["how"] | "left out";
  found: boolean;
}

export interface QuestionScore {
  question: Question;
  /** Every lecture the question needs holds its answer in what was sent. */
  answered: boolean;
  lectures: LectureScore[];
  /** Weighted characters of lecture text sent. */
  sentSize: number;
}

export function scoreQuestion(question: Question, sent: readonly Sent[]): QuestionScore {
  const lectures = question.expected.map(({ lecture, match }): LectureScore => {
    const source = sent.find((s) => s.lecture === lecture);
    if (!source) return { lecture, how: "left out", found: false };
    if (!match) return { lecture, how: source.how, found: source.how !== "summary" };
    const text = normalizeForMatch(source.text);
    return { lecture, how: source.how, found: match.some((w) => text.includes(normalizeForMatch(w))) };
  });
  return {
    question,
    answered: lectures.every((l) => l.found),
    lectures,
    sentSize: sent.reduce((sum, s) => sum + weightedLength(s.text), 0),
  };
}

/** What the plan asks of a strategy before anything is built on it. */
export const NEEDED_SHARE = { topic: 0.95, detail: 0.9 } as const;
const NEEDED_QUESTIONS = 20;
const NEEDED_DETAIL = 8;
/** A library that fits the budget is sent whole by any strategy, so it shows nothing. */
const LIBRARY_TIMES_BUDGET = 2;

export interface Verdict {
  verdict: "pass" | "fail" | "incomplete";
  /** Share of each kind answered; 1 when there are none. */
  topic: number;
  detail: number;
  questions: number;
  /** Library size over the budget. */
  libraryTimesBudget: number;
  /** Why the cases aren't enough to pass, if they aren't. */
  missing: string[];
}

export function judge(scores: readonly QuestionScore[], library: readonly Lecture[], budget: number): Verdict {
  const share = (kind: Question["kind"]) => {
    const of = scores.filter((s) => s.question.kind === kind);
    return of.length === 0 ? 1 : of.filter((s) => s.answered).length / of.length;
  };
  const topic = share("topic");
  const detail = share("detail");
  const libraryTimesBudget = library.reduce((sum, l) => sum + weightedLength(l.transcript), 0) / budget;

  const languageOf = new Map(library.map((l) => [l.name, l.language]));
  const languages = new Set(scores.flatMap((s) => s.question.expected.map((e) => languageOf.get(e.lecture))));
  const missing = [
    scores.length < NEEDED_QUESTIONS && `at least ${NEEDED_QUESTIONS} questions (${scores.length})`,
    scores.filter((s) => s.question.kind === "detail").length < NEEDED_DETAIL && `at least ${NEEDED_DETAIL} detail questions`,
    !(languages.has("en") && languages.has("ja")) && "questions about both English and Japanese lectures",
    libraryTimesBudget < LIBRARY_TIMES_BUDGET &&
      `a library at least ${LIBRARY_TIMES_BUDGET} times the budget (${libraryTimesBudget.toFixed(1)}); add lectures or lower ROUTING_EVAL_BUDGET`,
  ].filter((m): m is string => Boolean(m));

  const passed = topic >= NEEDED_SHARE.topic && detail >= NEEDED_SHARE.detail;
  return {
    verdict: !passed ? "fail" : missing.length === 0 ? "pass" : "incomplete",
    topic,
    detail,
    questions: scores.length,
    libraryTimesBudget,
    missing,
  };
}

/** ROUTING_EVAL_BUDGET, or the app's budget. */
export function evalBudget(value: string | undefined, fallback: number): number {
  if (value === undefined || value === "") return fallback;
  const budget = Number(value);
  // Below this, the Planner's share and the catalog leave nothing for lectures.
  if (!Number.isInteger(budget) || budget < 20_000) throw new Error("ROUTING_EVAL_BUDGET must be a whole number of at least 20000.");
  return budget;
}
