import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { scanTranscript } from "@/lib/planner/scan";
import { scanMessages } from "../../workers/ai/scan-prompt.js";
import { workersAi } from "./model";
import { buildReport, summaryLines, type CaseRun } from "./report";
import { caseSchema, judge, scoreCase } from "./score";

/** `pnpm eval:planner`: see README.md in this folder. Calls the real model, so it isn't part of `pnpm test`. */

const CASES = path.join(import.meta.dirname, "cases");

function loadCases() {
  let files: string[];
  try {
    files = readdirSync(CASES);
  } catch {
    files = [];
  }
  const names = files.filter((f) => f.endsWith(".txt")).map((f) => f.slice(0, -4));
  if (names.length === 0) throw new Error(`No transcripts in ${CASES}. See tests/planner-eval/README.md.`);

  return names.sort().map((name) => {
    // The expected items must be written before the model is asked.
    if (!files.includes(`${name}.json`)) throw new Error(`${name}.txt has no ${name}.json with its expected items.`);
    const parsed = caseSchema.safeParse(JSON.parse(readFileSync(path.join(CASES, `${name}.json`), "utf8")));
    if (!parsed.success) throw new Error(`${name}.json: ${parsed.error.message}`);
    return { name, transcript: readFileSync(path.join(CASES, `${name}.txt`), "utf8"), ...parsed.data };
  });
}

it("the scan finds what the transcripts say", { timeout: 30 * 60_000 }, async () => {
  const { CLOUDFLARE_ACCOUNT_ID: accountId, CLOUDFLARE_API_TOKEN: apiToken } = process.env;
  const cases = loadCases();
  if (!accountId || !apiToken) throw new Error("Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN.");
  const ask = workersAi({ accountId, apiToken });

  const runs: CaseRun[] = [];
  for (const { name, transcript, language, lectureDate, upcoming, expected } of cases) {
    const result = await scanTranscript(transcript, {
      lectureDate,
      upcomingCount: upcoming.length,
      ask: (text) => ask(scanMessages({ text, lectureDate, upcoming })),
    });
    runs.push({ name, language, result, score: result && scoreCase(expected, result.items) });
  }

  const verdict = judge(runs);
  const report = path.join(CASES, "report.md");
  writeFileSync(report, buildReport(verdict, runs));
  console.log(`${summaryLines(verdict, runs.length)}\nDetails: ${report}`);
  expect(verdict.verdict).toBe("pass");
});
