import { z } from "zod";
import type { Database } from "@/lib/supabase/database.types";

/**
 * Usage limits: what the app says when the database refuses a use, and the shape
 * of `get_my_limits()` as the Usage dialog shows it. The database does the
 * counting and enforcing; nothing here decides what is allowed.
 */

/** When the counts next start over. The database counts by UTC days and months. */
function nextResets(now: Date) {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  return {
    day: new Date(Date.UTC(year, month, now.getUTCDate() + 1)),
    month: new Date(Date.UTC(year, month + 1, 1)),
  };
}

const plural = (n: number, unit: string) => (n ? `${n} ${unit}${n === 1 ? "" : "s"}` : "");

/**
 * "3 hours 20 minutes", or "12 days 4 hours". Refusals are worded on the server,
 * which doesn't know the user's time zone, so they say how long rather than when.
 */
function timeUntil(now: Date, then: Date) {
  const minutes = Math.ceil((then.getTime() - now.getTime()) / 60_000);
  if (minutes < 24 * 60) return [plural(Math.floor(minutes / 60), "hour"), plural(minutes % 60, "minute")].filter(Boolean).join(" ");
  const hours = Math.ceil(minutes / 60);
  return [plural(Math.floor(hours / 24), "day"), plural(hours % 24, "hour")].filter(Boolean).join(" ");
}

/** The next resets on the viewer's clock, so only for the browser: "7:00 PM" and "Dec 31 at 7:00 PM". */
export function localResetTimes(now: Date, timeZone?: string) {
  const resets = nextResets(now);
  const time = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone });
  const date = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone });
  return { day: time.format(resets.day), month: `${date.format(resets.month)} at ${time.format(resets.month)}` };
}

/** What is counted, as the user reads it once a day's worth is used up. */
const USED_UP = {
  recordings: "You've started all of today's recordings.",
  chat_answers: "You've used all of today's answers.",
  recording_answers: "You've used all of today's questions about recordings.",
  summaries: "You've used all of today's summaries.",
  planner_scans: "You've used all of today's lecture checks for the Planner.",
};

export type QuotaMetric = keyof typeof USED_UP;

/** Why a use of `metric` was refused, or null when the error isn't about a limit. */
export function quotaMessage(metric: QuotaMetric, error: { code?: string; details?: string | null }, now = new Date()): string | null {
  const resets = nextResets(now);
  const today = timeUntil(now, resets.day);
  if (error.code === "QU002") return `Crab.ai has reached today's limit on AI requests for all users. It resets in ${today}.`;
  if (error.code !== "QU001") return null;
  // Only recordings have a monthly limit as well.
  if (error.details === "month") return `You've started all of this month's recordings. The limit resets in ${timeUntil(now, resets.month)}.`;
  return `${USED_UP[metric]} The limit resets in ${today}.`;
}

const count = z.number().int();

const limitsSchema = z.object({
  plan: z.string(),
  metrics: z.array(
    z.object({
      metric: z.string(),
      /** Null means unlimited, as for the month. */
      day_limit: count.nullable(),
      month_limit: count.nullable(),
      day_used: count,
      month_used: count,
    }),
  ),
});

/** The rows of the Usage dialog, in order. A metric not named here isn't shown. */
const SHOWN: { metric: QuotaMetric; label: string; monthly?: true }[] = [
  { metric: "recordings", label: "New recordings", monthly: true },
  { metric: "chat_answers", label: "Chat answers" },
  { metric: "recording_answers", label: "Questions about a recording" },
  { metric: "summaries", label: "Summaries" },
  { metric: "planner_scans", label: "Lectures checked for the Planner" },
];

export interface UsagePeriod {
  name: "Today" | "This month";
  used: number;
  /** Null means unlimited, as for `left`. */
  limit: number | null;
  left: number | null;
}

export interface PlanUsage {
  plan: string;
  items: { metric: QuotaMetric; label: string; periods: UsagePeriod[] }[];
}

const remaining = (used: number, limit: number | null) => (limit === null ? null : Math.max(0, limit - used));

/** The result of `get_my_limits()` as the page shows it, or null when it isn't one. */
export function toPlanUsage(data: unknown): PlanUsage | null {
  const parsed = limitsSchema.safeParse(data);
  if (!parsed.success) return null;
  const { plan, metrics } = parsed.data;

  const items = SHOWN.flatMap(({ metric, label, monthly }) => {
    const row = metrics.find((m) => m.metric === metric);
    if (!row) return [];
    const monthLeft = remaining(row.month_used, row.month_limit);
    const dayLeft = remaining(row.day_used, row.day_limit);
    // A used-up month leaves nothing for today either.
    const left = monthLeft === null ? dayLeft : Math.min(monthLeft, dayLeft ?? monthLeft);
    const periods: UsagePeriod[] = [{ name: "Today", used: row.day_used, limit: row.day_limit, left }];
    if (monthly) periods.push({ name: "This month", used: row.month_used, limit: row.month_limit, left: monthLeft });
    return [{ metric, label, periods }];
  });
  return { plan, items };
}

type PlanRow = Database["public"]["Tables"]["plans"]["Row"];

/** Describe a plan's limits, one line each, for its card in settings. */
export function planFeatures(plan: PlanRow): string[] {
  const line = (limit: number | null, one: string, many: string) =>
    `${limit ?? "Unlimited"} ${limit === 1 ? one : many} a day`;
  const month = plan.recordings_per_month === null ? "" : `, ${plan.recordings_per_month} a month`;
  return [
    line(plan.recordings_per_day, "new recording", "new recordings") + month,
    line(plan.chat_answers_per_day, "chat answer", "chat answers"),
    line(plan.recording_answers_per_day, "answer about a recording", "answers about recordings"),
    line(plan.summaries_per_day, "summary", "summaries"),
    line(plan.planner_scans_per_day, "Planner lecture check", "Planner lecture checks"),
  ];
}

/** How full a period's bar is, from 0 to 100, or null when there is no limit to fill. */
export function usedPercent({ used, limit }: UsagePeriod): number | null {
  if (limit === null) return null;
  // A limit of nothing is already used up.
  return limit > 0 ? Math.min(100, (used / limit) * 100) : 100;
}

/** "3 of 10 used · 7 left", or "3 used · no limit". */
export function describeUse({ used, limit, left }: UsagePeriod): string {
  if (left === null) return `${used} used · no limit`;
  if (limit === null) return `${used} used · ${left} left`;
  return `${used} of ${limit} used · ${left} left`;
}
