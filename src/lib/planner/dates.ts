import { z } from "zod";

/**
 * Turns what a lecturer said about a date into a calendar date. The model only
 * reports the words (workers/ai/scan-prompt.js); the arithmetic is here, and
 * anything unclear gives no date, because a wrong deadline is worse than none.
 *
 * Dates are "YYYY-MM-DD" with no time zone: "Friday" means the clock where the
 * class is. Weeks start on Monday.
 */

const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;

const weekday = z.enum(WEEKDAYS);

export const whenSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("date"), month: z.int().min(1).max(12), day: z.int().min(1).max(31), weekday: weekday.nullish() }),
  z.object({ kind: z.literal("weekday"), weekday, week: z.enum(["this", "next", "next_week", "week_after_next"]).nullish() }),
  z.object({ kind: z.literal("in"), count: z.int().min(0).max(365), unit: z.enum(["days", "weeks"]) }),
]);

export type When = z.infer<typeof whenSchema>;

export const DAY_MS = 86_400_000;
/**
 * A month and day further ahead than this has more likely just passed (or was
 * misheard) than been announced almost a year early.
 */
const MAX_DAYS_AHEAD = 300;

export const toTime = (date: string) => Date.parse(`${date}T00:00:00Z`);
export const toDate = (time: number) => new Date(time).toISOString().slice(0, 10);
/** 0 is Monday. */
export const weekdayOf = (time: number) => (new Date(time).getUTCDay() + 6) % 7;

/** The lecture's date on the clock of `timeZone` (an IANA name). */
export function localDate(instant: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(
    new Date(instant),
  );
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)!.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** The next time this month and day comes round, on or after the lecture. */
function monthDay(lecture: number, { month, day, weekday }: Extract<When, { kind: "date" }>): number | null {
  const year = new Date(lecture).getUTCFullYear();
  // Eight years covers the longest wait for a February 29.
  for (let y = year; y <= year + 8; y++) {
    const time = Date.UTC(y, month - 1, day);
    // Date.UTC rolls February 30 over into March.
    if (new Date(time).getUTCDate() !== day || time < lecture) continue;
    if (time - lecture > MAX_DAYS_AHEAD * DAY_MS) return null;
    // "Friday, March 3rd" when March 3rd isn't a Friday: one of the two was misheard.
    return weekday && WEEKDAYS[weekdayOf(time)] !== weekday ? null : time;
  }
  return null;
}

function weekdayDate(lecture: number, { weekday, week }: Extract<When, { kind: "weekday" }>): number | null {
  const inThisWeek = lecture + (WEEKDAYS.indexOf(weekday) - weekdayOf(lecture)) * DAY_MS;
  const inNextWeek = inThisWeek + 7 * DAY_MS;
  switch (week) {
    case "this":
      return inThisWeek >= lecture ? inThisWeek : null;
    case "next":
      // While this week's day is still ahead, "next Friday" could mean either one.
      return inThisWeek > lecture ? null : inNextWeek;
    case "next_week":
      return inNextWeek;
    case "week_after_next":
      return inNextWeek + 7 * DAY_MS;
    default:
      return inThisWeek > lecture ? inThisWeek : inNextWeek;
  }
}

/**
 * "The week of January 4th" names a week, not a day, but the model reports it as
 * the date in it.
 */
export const namesAWeek = (dateWords: string) => /\bweek of\b|日の週/i.test(dateWords);

export function resolveDate(when: When, lectureDate: string): string | null {
  const lecture = toTime(lectureDate);
  const time =
    when.kind === "date"
      ? monthDay(lecture, when)
      : when.kind === "weekday"
        ? weekdayDate(lecture, when)
        : lecture + when.count * (when.unit === "weeks" ? 7 : 1) * DAY_MS;
  return time === null ? null : toDate(time);
}
