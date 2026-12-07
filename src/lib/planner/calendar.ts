import { DAY_MS, toDate, toTime, weekdayOf } from "./dates";
import { byDue, type PlannerItem } from "./view";

/**
 * The Planner's month grid. Dates are "YYYY-MM-DD" with no time zone, and weeks
 * start on Monday, as in the timeline.
 */

const addDays = (date: string, days: number) => toDate(toTime(date) + days * DAY_MS);

/** The same day `months` later, or that month's last day when it is shorter. */
export function addMonths(date: string, months: number): string {
  const [year, month, day] = date.split("-").map(Number);
  // Day 0 of the month after is the last day of the one wanted.
  const lastDay = new Date(Date.UTC(year, month + months, 0)).getUTCDate();
  return toDate(Date.UTC(year, month - 1 + months, Math.min(day, lastDay)));
}

/** The whole weeks that hold the month of `date`, the neighbouring months' days included. */
export function monthWeeks(date: string): string[][] {
  const first = `${date.slice(0, 7)}-01`;
  const start = addDays(first, -weekdayOf(toTime(first)));
  const weeks: string[][] = [];
  for (let monday = start; weeks.length === 0 || monday.slice(0, 7) === date.slice(0, 7); monday = addDays(monday, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(monday, i)));
  }
  return weeks;
}

/** The day a key moves to from `date`, or null for a key the grid leaves alone. */
export function dayForKey(date: string, key: string): string | null {
  const weekday = weekdayOf(toTime(date));
  switch (key) {
    case "ArrowLeft":
      return addDays(date, -1);
    case "ArrowRight":
      return addDays(date, 1);
    case "ArrowUp":
      return addDays(date, -7);
    case "ArrowDown":
      return addDays(date, 7);
    case "Home":
      return addDays(date, -weekday);
    case "End":
      return addDays(date, 6 - weekday);
    case "PageUp":
      return addMonths(date, -1);
    case "PageDown":
      return addMonths(date, 1);
    default:
      return null;
  }
}

/** What each day holds, what is still to do first, and what has no date. */
export function toCalendar(items: readonly PlannerItem[]): { byDay: Map<string, PlannerItem[]>; undated: PlannerItem[] } {
  const byDay = new Map<string, PlannerItem[]>();
  const undated: PlannerItem[] = [];
  for (const item of [...items].sort((a, b) => Number(Boolean(a.doneAt)) - Number(Boolean(b.doneAt)) || byDue(a, b))) {
    if (item.dueDate === null) undated.push(item);
    else byDay.set(item.dueDate, [...(byDay.get(item.dueDate) ?? []), item]);
  }
  return { byDay, undated };
}

const format = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" }).format(toTime(date));

/** "January 2026". */
export const monthName = (date: string) => format(date, { month: "long", year: "numeric" });

/** "Thursday, January 15, 2026". */
export const dayName = (date: string) => format(date, { weekday: "long", month: "long", day: "numeric", year: "numeric" });

/** A day as it is read out: its date, how much is on it, and how much of that waits for review. */
export function dayAnnouncement(date: string, items: readonly PlannerItem[]): string {
  const suggested = items.filter((item) => item.suggested).length;
  const count = items.length === 0 ? "no items" : `${items.length} ${items.length === 1 ? "item" : "items"}`;
  return `${dayName(date)}, ${count}${suggested > 0 ? `, ${suggested} suggested` : ""}`;
}
