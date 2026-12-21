import { writeFileSync } from "node:fs";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { CHAT_BUDGET } from "@/lib/chat/chat-context";
import { DEFAULT_QUESTIONS, readCases } from "./cases";
import { buildReport, reportFile, summaryLines } from "./report";
import { evalBudget, judge, scoreQuestion } from "./score";
import { onDeployedWorker, STRATEGIES } from "./strategies";

/** `pnpm eval:routing`: see README.md in this folder. Kept out of `pnpm test`, since it reads real lectures. */

// The worker's code is the app's own (src/server/ai.ts), which only the server may import.
vi.mock("server-only", () => ({}));

const CASES = process.env.ROUTING_EVAL_CASES || path.join(import.meta.dirname, "cases");

it("what a question sends holds its answer", { timeout: 30 * 60_000 }, async () => {
  const name = process.env.ROUTING_EVAL_STRATEGY || "today";
  const make = STRATEGIES[name];
  if (!make) throw new Error(`No strategy "${name}". There is: ${Object.keys(STRATEGIES).join(", ")}.`);

  const budget = evalBudget(process.env.ROUTING_EVAL_BUDGET, CHAT_BUDGET);
  const questionsFile = process.env.ROUTING_EVAL_QUESTIONS || DEFAULT_QUESTIONS;
  const { library, questions } = readCases(CASES, questionsFile);
  const strategy = make(library, { casesDir: CASES });

  const scores = [];
  for (const question of questions) scores.push(scoreQuestion(question, await strategy.choose(question, budget)));

  const verdict = judge(scores, library, budget);
  // `today` asks no model, so the target means nothing to it.
  const worker = onDeployedWorker() && name !== "today";
  const summary = summaryLines(name, budget, verdict, scores, [
    ...(worker ? ["Target: the deployed worker"] : []),
    ...(questionsFile === DEFAULT_QUESTIONS ? [] : [`Questions: ${questionsFile}`]),
    ...(strategy.notes?.() ?? []),
  ]);
  const report = path.join(CASES, reportFile(worker ? `${name}-worker` : name, questionsFile));
  writeFileSync(report, buildReport(summary, scores));
  console.log(`${summary}\nDetails: ${report}`);
  expect(verdict.verdict).toBe("pass");
});
