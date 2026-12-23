import { writeFileSync } from "node:fs";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { withoutTimes } from "@/lib/transcript";
import { readAcrossCases, sourcesFor } from "./across";
import { readCases, timedText } from "./cases";
import { target, type Ask, type AskAcross } from "./model";
import { buildReport, judge, resultLine, scoreAcross, scoreAnswers, summaryLines, type Answers, type Score } from "./score";

/** `pnpm eval:times`: see README.md in this folder. Calls the real model, so it isn't part of `pnpm test`. */

vi.mock("server-only", () => ({}));

const CASES = path.join(import.meta.dirname, "cases");
const LIBRARY = process.env.TIMES_EVAL_LIBRARY || path.join(import.meta.dirname, "../routing-eval/cases/library");

/** Questions asked side by side. */
const AT_ONCE = 4;

/** One question, to be asked with the times and without. */
interface Case {
  ask: (timed: boolean) => Promise<string | null>;
  score: (answers: Answers) => Score;
}

function recordingCases(ask: Ask): Case[] {
  const { questions, lectures } = readCases(CASES, LIBRARY);
  return questions.map((question) => {
    const lecture = lectures.get(question.lecture)!;
    const transcript = timedText(lecture.paragraphs);
    return {
      ask: (timed) => ask(timed ? transcript : withoutTimes(transcript), question.question),
      score: (answers) => scoreAnswers(question, lecture, answers),
    };
  });
}

function acrossCases(ask: AskAcross): Case[] {
  const { questions, library } = readAcrossCases(CASES, LIBRARY);
  return questions.map((question) => {
    const { sources, catalog, lectures } = sourcesFor(question, library);
    const plain = sources.map((source) => ({ ...source, text: withoutTimes(source.text) }));
    return {
      ask: (timed) => ask(timed ? sources : plain, catalog, question.question),
      score: (answers) => scoreAcross(question, lectures, answers),
    };
  });
}

it("the times cited are where the answer was said", { timeout: 60 * 60_000 }, async () => {
  const { suffix, ask, askAcross } = target();
  const across = process.env.TIMES_EVAL_CHAT === "across";
  const cases = across ? acrossCases(askAcross) : recordingCases(ask);

  const scores: Score[] = [];
  let done = 0;
  const waiting = [...cases.entries()];
  async function askNext() {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      const [index, asked] = next;
      scores[index] = asked.score({ timed: await asked.ask(true), plain: await asked.ask(false) });
      // Past Vitest, which holds back what a test logs.
      process.stderr.write(`${++done}/${cases.length} ${resultLine(scores[index])}\n`);
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, askNext));

  const verdict = judge(scores);
  const summary = summaryLines(verdict, scores.length);
  const report = path.join(CASES, `report${across ? "-across" : ""}${suffix}.md`);
  writeFileSync(report, buildReport(summary, scores));
  console.log(`${summary}\nDetails: ${report}`);
  expect(verdict.passed).toBe(true);
});
