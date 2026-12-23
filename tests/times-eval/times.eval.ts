import { writeFileSync } from "node:fs";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { readCases, timedText } from "./cases";
import { target } from "./model";
import { buildReport, judge, scoreAnswers, summaryLines, type Score } from "./score";

/** `pnpm eval:times`: see README.md in this folder. Calls the real model, so it isn't part of `pnpm test`. */

vi.mock("server-only", () => ({}));

const CASES = path.join(import.meta.dirname, "cases");
const LIBRARY = process.env.TIMES_EVAL_LIBRARY || path.join(import.meta.dirname, "../routing-eval/cases/library");

/** Questions asked side by side. */
const AT_ONCE = 4;

it("the times cited are where the answer was said", { timeout: 60 * 60_000 }, async () => {
  const { questions, lectures } = readCases(CASES, LIBRARY);
  const { suffix, ask } = target();

  const scores: Score[] = [];
  let done = 0;
  const waiting = [...questions.entries()];
  async function askNext() {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      const [index, question] = next;
      const lecture = lectures.get(question.lecture)!;
      const timed = await ask(timedText(lecture.paragraphs), question.question);
      const plain = await ask(lecture.paragraphs.map((p) => p.text).join(" "), question.question);
      scores[index] = scoreAnswers(question, lecture, { timed, plain });
      // Past Vitest, which holds back what a test logs.
      process.stderr.write(`${++done}/${questions.length} ${question.question}\n`);
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, askNext));

  const verdict = judge(scores);
  const summary = summaryLines(verdict, scores.length);
  const report = path.join(CASES, `report${suffix}.md`);
  writeFileSync(report, buildReport(summary, scores));
  console.log(`${summary}\nDetails: ${report}`);
  expect(verdict.passed).toBe(true);
});
