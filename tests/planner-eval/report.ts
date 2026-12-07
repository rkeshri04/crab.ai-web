import type { ScanItem, ScanResult } from "@/lib/planner/result";
import type { CaseScore, EvalCase, Verdict } from "./score";

export interface CaseRun {
  name: string;
  language: EvalCase["language"];
  /** Null when the scan failed. */
  result: ScanResult | null;
  score: CaseScore | null;
}

const percent = (share: number) => `${Math.round(share * 100)}%`;
const itemLine = (i: ScanItem) =>
  `${i.type} · ${i.title} · ${i.dueDate ?? "no date"}${i.dueTime ? ` ${i.dueTime}` : ""}${i.dateWords ? ` ("${i.dateWords}")` : ""}\n  > ${i.quote}`;

function caseSection({ name, result, score }: CaseRun): string {
  if (!result || !score) return `## ${name}\n\n**The scan failed.**`;
  const list = (title: string, lines: string[]) => (lines.length ? `\n${title}:\n${lines.map((l) => `- ${l}`).join("\n")}\n` : "");
  return [
    `## ${name}`,
    `\n${score.right} of ${score.found} found are right; ${score.right} of ${score.expected} expected were found.\n`,
    list("Found", result.items.map(itemLine)),
    list("Not expected", score.extra.map(itemLine)),
    list("Missed", score.missed.map((m) => `${m.type} · ${m.match.join(" / ")} · ${m.date ?? "no date"}`)),
    list("Wrong dates", score.wrongDates.map((w) => `${w.item.title}: ${w.item.dueDate}, expected ${w.expected ?? "no date"}`)),
    list("Hints (not scored)", result.hints.map((h) => `${h.text}\n  > ${h.quote}`)),
  ]
    .filter(Boolean)
    .join("\n");
}

export function summaryLines(verdict: Verdict, cases: number): string {
  return [
    `Verdict: ${verdict.verdict.toUpperCase()} (${cases} transcripts)`,
    `Found items that are right: ${percent(verdict.precision)} (needs 80%)`,
    `Real items that were found: ${percent(verdict.recall)} (needs 80%)`,
    `Wrong dates: ${verdict.wrongDates} (needs 0)`,
    `Missing dates: ${verdict.missingDates} (allowed)`,
  ].join("\n");
}

export const buildReport = (verdict: Verdict, runs: readonly CaseRun[]) =>
  `# Planner scan evaluation\n\n${summaryLines(verdict, runs.length).replace(/\n/g, "  \n")}\n\n${runs.map(caseSection).join("\n\n")}\n`;
