import { NEEDED_SHARE, type QuestionScore, type Verdict } from "./score";

const percent = (share: number) => `${Math.round(share * 100)}%`;

export function summaryLines(
  strategy: string,
  budget: number,
  verdict: Verdict,
  scores: readonly QuestionScore[],
  notes: readonly string[] = [],
): string {
  const average = scores.length ? Math.round(scores.reduce((sum, s) => sum + s.sentSize, 0) / scores.length) : 0;
  return [
    `Verdict: ${verdict.verdict.toUpperCase()} (strategy "${strategy}", ${verdict.questions} questions, budget ${budget})`,
    `Topic questions answered: ${percent(verdict.topic)} (needs ${percent(NEEDED_SHARE.topic)})`,
    `Detail questions answered: ${percent(verdict.detail)} (needs ${percent(NEEDED_SHARE.detail)})`,
    `Library: ${verdict.libraryTimesBudget.toFixed(1)} times the budget`,
    `Lecture text sent per question: ${average} weighted characters on average`,
    ...notes,
    ...(verdict.missing.length ? [`Still needed for a pass: ${verdict.missing.join("; ")}`] : []),
  ].join("\n");
}

function questionLine({ question, answered, lectures }: QuestionScore): string {
  const parts = lectures.map((l) => `${l.lecture}: ${l.how}${l.found ? "" : ", answer not sent"}`);
  return `- **${answered ? "Answered" : "Missed"}** (${question.kind}) ${question.question}\n  ${parts.join("; ")}`;
}

/** Missed questions first, since they are what to look at. */
export function buildReport(summary: string, scores: readonly QuestionScore[]): string {
  const ordered = [...scores].sort((a, b) => Number(a.answered) - Number(b.answered));
  return `# Lecture routing evaluation\n\n${summary.replace(/\n/g, "  \n")}\n\n## Questions\n\n${ordered.map(questionLine).join("\n")}\n`;
}

/**
 * Where a run's report goes. The default questions keep the plain name; another
 * file adds its own, so a held-out run never overwrites a tuning run's report.
 */
export function reportFile(strategy: string, questionsFile: string): string {
  const stem = questionsFile.replace(/\.json$/, "");
  return stem === "questions" ? `report-${strategy}.md` : `report-${strategy}-${stem.replace(/^questions-?/, "") || stem}.md`;
}
