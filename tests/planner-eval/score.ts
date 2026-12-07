import { z } from "zod";
import { normalizeForMatch } from "@/lib/planner/quote";
import { PLANNER_TYPES, type ScanItem } from "@/lib/planner/result";

/** Compares what a scan found with what was written down beforehand. */

const date = z.iso.date();

export const caseSchema = z.strictObject({
  language: z.enum(["en", "ja"]),
  lectureDate: date,
  upcoming: z
    .array(z.strictObject({ type: z.enum(PLANNER_TYPES), title: z.string(), course: z.string(), date: date.nullable() }))
    .default([]),
  expected: z.array(
    z.strictObject({
      type: z.enum(PLANNER_TYPES),
      /** Null when the lecture doesn't give a clear date. */
      date: date.nullable(),
      /** Words, any one of which the found title or quote must hold. */
      match: z.union([z.string(), z.array(z.string()).min(1)]).transform((m) => [m].flat()),
    }),
  ),
});

export type EvalCase = z.infer<typeof caseSchema>;
type Expected = EvalCase["expected"][number];

export interface CaseScore {
  found: number;
  right: number;
  expected: number;
  /** Found items that match nothing written down, or repeat one that does. */
  extra: ScanItem[];
  missed: Expected[];
  wrongDates: { item: ScanItem; expected: string | null }[];
  /** Right items that have no date although one was expected. */
  missingDates: number;
}

function describes(expected: Expected, item: ScanItem): boolean {
  const text = normalizeForMatch(`${item.title} ${item.quote}`);
  return expected.type === item.type && expected.match.some((words) => text.includes(normalizeForMatch(words)));
}

export function scoreCase(expected: readonly Expected[], items: readonly ScanItem[]): CaseScore {
  const pairs = new Map<Expected, ScanItem>();
  const unpaired = new Set(items);
  // Items with the right date are paired first, so two similar ones don't swap.
  for (const exactDate of [true, false]) {
    for (const wanted of expected) {
      if (pairs.has(wanted)) continue;
      const item = [...unpaired].find((i) => describes(wanted, i) && (!exactDate || i.dueDate === wanted.date));
      if (!item) continue;
      pairs.set(wanted, item);
      unpaired.delete(item);
    }
  }

  const wrongDates: CaseScore["wrongDates"] = [];
  for (const [wanted, item] of pairs) {
    if (item.dueDate && item.dueDate !== wanted.date) wrongDates.push({ item, expected: wanted.date });
  }
  // A second copy of a real item with another date is a wrong date too.
  for (const item of unpaired) {
    const same = expected.filter((wanted) => describes(wanted, item));
    if (item.dueDate && same.length > 0 && !same.some((wanted) => wanted.date === item.dueDate)) {
      wrongDates.push({ item, expected: same[0].date });
    }
  }

  return {
    found: items.length,
    right: pairs.size,
    expected: expected.length,
    extra: [...unpaired],
    missed: expected.filter((wanted) => !pairs.has(wanted)),
    wrongDates,
    missingDates: [...pairs].filter(([wanted, item]) => wanted.date && !item.dueDate).length,
  };
}

/** What phase 2 of the plan asks for. */
const NEEDED_CASES = 10;
const NEEDED_SHARE = 0.8;

export interface Verdict {
  verdict: "pass" | "fail" | "incomplete";
  /** The share of found items that are right, and of real items that were found. */
  precision: number;
  recall: number;
  wrongDates: number;
  missingDates: number;
}

export function judge(cases: readonly { language: EvalCase["language"]; score: CaseScore | null }[]): Verdict {
  const scores = cases.flatMap((c) => c.score ?? []);
  const sum = (of: (s: CaseScore) => number) => scores.reduce((total, s) => total + of(s), 0);
  const share = (part: number, whole: number) => (whole === 0 ? 1 : part / whole);

  const precision = share(sum((s) => s.right), sum((s) => s.found));
  const recall = share(sum((s) => s.right), sum((s) => s.expected));
  const wrongDates = sum((s) => s.wrongDates.length);

  const passed = precision >= NEEDED_SHARE && recall >= NEEDED_SHARE && wrongDates === 0 && scores.length === cases.length;
  const enough = cases.length >= NEEDED_CASES && (["en", "ja"] as const).every((l) => cases.some((c) => c.language === l));
  return {
    verdict: !passed ? "fail" : enough ? "pass" : "incomplete",
    precision,
    recall,
    wrongDates,
    missingDates: sum((s) => s.missingDates),
  };
}
