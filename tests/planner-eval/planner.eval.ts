import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { scanTranscript } from "@/lib/planner/scan";
import { scanMessages } from "../../workers/ai/scan-prompt.js";
import { deployedWorker, workersAi, type Ask } from "./model";
import { buildReport, summaryLines, type CaseRun } from "./report";
import { caseSchema, judge, scoreCase } from "./score";

/** `pnpm eval:planner`: see README.md in this folder. Calls the real model, so it isn't part of `pnpm test`. */

vi.mock("server-only", () => ({}));

const CASES = path.join(import.meta.dirname, "cases");

function loadCases() {
  let files: string[];
  try {
    files = readdirSync(CASES);
  } catch {
    files = [];
  }
  const only = process.env.PLANNER_EVAL_ONLY ?? "";
  const names = files.filter((f) => f.endsWith(".txt") && f.startsWith(only)).map((f) => f.slice(0, -4));
  if (names.length === 0) throw new Error(`No transcripts in ${CASES}. See tests/planner-eval/README.md.`);

  return names.sort().map((name) => {
    // The expected items must be written before the model is asked.
    if (!files.includes(`${name}.json`)) throw new Error(`${name}.txt has no ${name}.json with its expected items.`);
    const parsed = caseSchema.safeParse(JSON.parse(readFileSync(path.join(CASES, `${name}.json`), "utf8")));
    if (!parsed.success) throw new Error(`${name}.json: ${parsed.error.message}`);
    return { name, transcript: readFileSync(path.join(CASES, `${name}.txt`), "utf8"), ...parsed.data };
  });
}

/** The model with the local prompt, or with PLANNER_EVAL_TARGET=worker the worker the app uses. */
function target(): { suffix: string; ask: Ask } {
  if (process.env.PLANNER_EVAL_TARGET === "worker") {
    // CRAB_AI_WORKER_URL and CRAB_AI_WORKER_SECRET, as the app reads them.
    process.loadEnvFile(path.join(import.meta.dirname, "../../.env"));
    return { suffix: "-worker", ask: deployedWorker() };
  }
  const { CLOUDFLARE_ACCOUNT_ID: accountId, CLOUDFLARE_API_TOKEN: apiToken } = process.env;
  if (!accountId || !apiToken) throw new Error("Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN, or PLANNER_EVAL_TARGET=worker.");
  const model = workersAi({ accountId, apiToken });
  return { suffix: "", ask: ({ text, lectureDate, upcoming }) => model(scanMessages({ text, lectureDate, upcoming })) };
}

it("the scan finds what the transcripts say", { timeout: 30 * 60_000 }, async () => {
  const cases = loadCases();
  const { suffix, ask } = target();

  const runs: CaseRun[] = [];
  /** What the model said, piece by piece, for seeing why something was lost or misdated. */
  const answers: Record<string, (string | null)[]> = {};
  for (const { name, transcript, language, lectureDate, upcoming, expected } of cases) {
    const result = await scanTranscript(transcript, {
      lectureDate,
      upcomingCount: upcoming.length,
      ask: async (text) => {
        const answer = await ask({ text, lectureDate, upcoming });
        (answers[name] ??= []).push(answer);
        return answer;
      },
    });
    runs.push({ name, language, result, score: result && scoreCase(expected, result.items) });
  }

  const verdict = judge(runs);
  const report = path.join(CASES, `report${suffix}.md`);
  writeFileSync(report, buildReport(verdict, runs));
  writeFileSync(path.join(CASES, `answers${suffix}.json`), JSON.stringify(answers, null, 2));
  console.log(`${summaryLines(verdict, runs.length)}\nDetails: ${report}`);
  expect(verdict.verdict).toBe("pass");
});
