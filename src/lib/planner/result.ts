import { z } from "zod";
import { namesAWeek, resolveDate, whenSchema } from "./dates";
import { MIN_QUOTE_CHARS, normalizeForMatch, overlaps, quoteFinder } from "./quote";

/**
 * Reads the model's answer to a scan. It is untrusted (something said in a
 * lecture can steer the model), so every entry is checked on its own and kept
 * only if its quote is in the text the model read. The JSON shape is asked for
 * in workers/ai/scan-prompt.js.
 */

export const PLANNER_TYPES = ["exam", "quiz", "assignment", "prep"] as const;
export type PlannerType = (typeof PLANNER_TYPES)[number];

/** How many items one answer in chat can offer to add (suggestion.ts). */
export const MAX_SUGGESTIONS = 5;

/** The same lengths the database will allow, in characters as Postgres counts them. */
export const PLANNER_LIMITS = { title: 200, quote: 500, hint: 300, dateWords: 200, notes: 2000 };

export interface ScanItem {
  type: PlannerType;
  title: string;
  quote: string;
  /** What was said about when, also when it gave no date. */
  dateWords: string | null;
  dueDate: string | null;
  dueTime: string | null;
  /** The position in the upcoming list, from 1, of the item this one is. */
  sameAs: number | null;
}

export interface ScanHint {
  text: string;
  quote: string;
}

export interface ScanResult {
  items: ScanItem[];
  hints: ScanHint[];
}

/** One line of at most `max` characters, and not an empty one. */
export const tidy = (max: number) =>
  z
    .string()
    .transform((s) => Array.from(s.replace(/\s+/g, " ").trim()).slice(0, max).join(""))
    .pipe(z.string().min(1));

/** "HH:MM", 24-hour. */
export const clockSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

/** "Sunday at midnight" ends Sunday; 00:00 would show it a day early. */
export const endOfDay = (time: string) => (time === "00:00" ? "23:59" : time);

const itemSchema = z.object({
  type: z.enum(PLANNER_TYPES),
  title: tidy(PLANNER_LIMITS.title),
  quote: tidy(PLANNER_LIMITS.quote),
  // A bad value in these costs only the value, not the item.
  dateWords: tidy(PLANNER_LIMITS.dateWords).nullable().catch(null),
  when: whenSchema.nullable().catch(null),
  time: clockSchema.nullable().catch(null),
  sameAs: z.int().min(1).nullable().catch(null),
});

const hintSchema = z.object({ text: tidy(PLANNER_LIMITS.hint), quote: tidy(PLANNER_LIMITS.quote) });

const answerSchema = z.object({ items: z.array(z.unknown()), hints: z.array(z.unknown()).catch([]) });

/** The JSON object in the answer, which may arrive inside a code fence or a sentence. */
function parseAnswer(answer: string) {
  const start = answer.indexOf("{");
  const end = answer.lastIndexOf("}");
  if (start === -1 || end < start) return null;
  try {
    return answerSchema.safeParse(JSON.parse(answer.slice(start, end + 1))).data ?? null;
  } catch {
    return null;
  }
}

/** What the answer about one piece holds, or null when it isn't an answer at all. */
export function readScanAnswer(
  answer: string,
  { text, lectureDate, upcomingCount = 0 }: { text: string; lectureDate: string; upcomingCount?: number },
): ScanResult | null {
  const parsed = parseAnswer(answer);
  if (!parsed) return null;
  const said = quoteFinder(text);

  const items = parsed.items.flatMap((entry): ScanItem[] => {
    const item = itemSchema.safeParse(entry).data;
    if (!item || !said(item.quote, MIN_QUOTE_CHARS)) return [];
    // A date resting on words nobody said is invented.
    const dateWords = item.dateWords && said(item.dateWords) ? item.dateWords : null;
    const dueDate = dateWords && item.when && !namesAWeek(dateWords) ? resolveDate(item.when, lectureDate) : null;
    return [
      {
        type: item.type,
        title: item.title,
        quote: item.quote,
        dateWords,
        dueDate,
        dueTime: dueDate && item.time ? endOfDay(item.time) : null,
        sameAs: item.sameAs !== null && item.sameAs <= upcomingCount ? item.sameAs : null,
      },
    ];
  });

  const hints = parsed.hints.flatMap((entry): ScanHint[] => {
    const hint = hintSchema.safeParse(entry).data;
    return hint && said(hint.quote, MIN_QUOTE_CHARS) ? [hint] : [];
  });

  return { items, hints };
}

const sameTitle = (a: string, b: string) => normalizeForMatch(a) === normalizeForMatch(b);

function isSameItem(a: ScanItem, b: ScanItem): boolean {
  if (a.type !== b.type) return false;
  if (a.sameAs !== null && a.sameAs === b.sameAs) return true;
  if (a.dueDate && b.dueDate) return a.dueDate === b.dueDate;
  return sameTitle(a.title, b.title) || overlaps(a.quote, b.quote);
}

/**
 * Puts the pieces' results together. Only entries of different pieces are
 * compared: the overlap and repeated reminders show the same thing twice, while
 * two entries from one piece ("read chapter 6 and bring a calculator") are
 * two things even when they share a sentence.
 */
export function mergeScanResults(pieces: readonly ScanResult[]): ScanResult {
  const items: ScanItem[] = [];
  const hints: ScanHint[] = [];
  for (const piece of pieces) {
    // Each earlier item takes one repeat at most.
    const earlier = items.map((_, i) => i);
    const newItems: ScanItem[] = [];
    for (const item of piece.items) {
      const at = earlier.findIndex((i) => isSameItem(items[i], item));
      if (at === -1) {
        newItems.push(item);
        continue;
      }
      const [index] = earlier.splice(at, 1);
      const kept = items[index];
      // The later mention may be the one that says when.
      if (!kept.dueDate && item.dueDate) {
        items[index] = { ...kept, dueDate: item.dueDate, dueTime: item.dueTime, dateWords: item.dateWords };
      } else {
        items[index] = {
          ...kept,
          dueTime: kept.dueTime ?? (kept.dueDate === item.dueDate ? item.dueTime : null),
          dateWords: kept.dateWords ?? item.dateWords,
        };
      }
    }
    items.push(...newItems);
    hints.push(...piece.hints.filter((h) => !hints.some((k) => sameTitle(k.text, h.text) || overlaps(k.quote, h.quote))));
  }
  return { items, hints };
}
