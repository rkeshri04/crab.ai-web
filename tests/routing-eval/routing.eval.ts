import { writeFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { CHAT_BUDGET } from "@/lib/chat-context";
import { readCases } from "./cases";
import { buildReport, summaryLines } from "./report";
import { evalBudget, judge, scoreQuestion } from "./score";
import { STRATEGIES } from "./strategies";

/** `pnpm eval:routing`: see README.md in this folder. Kept out of `pnpm test`, since it reads real lectures. */

const CASES = process.env.ROUTING_EVAL_CASES || path.join(import.meta.dirname, "cases");

it("what a question sends holds its answer", { timeout: 30 * 60_000 }, async () => {
  const name = process.env.ROUTING_EVAL_STRATEGY || "today";
  const make = STRATEGIES[name];
  if (!make) throw new Error(`No strategy "${name}". There is: ${Object.keys(STRATEGIES).join(", ")}.`);

  const budget = evalBudget(process.env.ROUTING_EVAL_BUDGET, CHAT_BUDGET);
  const { library, questions } = readCases(CASES);
  const strategy = make(library, { casesDir: CASES });

  const scores = [];
  for (const question of questions) scores.push(scoreQuestion(question, await strategy.choose(question, budget)));

  const verdict = judge(scores, library, budget);
  const summary = summaryLines(name, budget, verdict, scores, strategy.notes?.());
  const report = path.join(CASES, `report-${name}.md`);
  writeFileSync(report, buildReport(summary, scores));
  console.log(`${summary}\nDetails: ${report}`);
  expect(verdict.verdict).toBe("pass");
});
