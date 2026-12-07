import { describe, expect, it } from "vitest";
import { localDate, namesAWeek, resolveDate, whenSchema, type When } from "@/lib/planner/dates";

// 2026-10-07 is a Wednesday.
const WEDNESDAY = "2026-10-07";
const weekday = (day: string, week?: string) => whenSchema.parse({ kind: "weekday", weekday: day, week });
const monthDay = (month: number, day: number, on?: string) => whenSchema.parse({ kind: "date", month, day, weekday: on });

describe("resolveDate", () => {
  it.each<[string, When, string | null]>([
    ["a plain weekday still ahead", weekday("friday"), "2026-10-09"],
    ["a plain weekday already passed", weekday("monday"), "2026-10-12"],
    ["the lecture's own weekday", weekday("wednesday"), "2026-10-14"],
    ["this Friday", weekday("friday", "this"), "2026-10-09"],
    ["this Wednesday, on a Wednesday", weekday("wednesday", "this"), "2026-10-07"],
    ["this Monday, already passed", weekday("monday", "this"), null],
    ["next Friday, which could be either", weekday("friday", "next"), null],
    ["next Monday, which can only be one", weekday("monday", "next"), "2026-10-12"],
    ["next Wednesday, on a Wednesday", weekday("wednesday", "next"), "2026-10-14"],
    ["Friday next week", weekday("friday", "next_week"), "2026-10-16"],
    ["Sunday next week", weekday("sunday", "next_week"), "2026-10-18"],
    ["Monday the week after next", weekday("monday", "week_after_next"), "2026-10-19"],
    ["today", { kind: "in", count: 0, unit: "days" }, "2026-10-07"],
    ["in two weeks", { kind: "in", count: 2, unit: "weeks" }, "2026-10-21"],
    ["a month and day ahead", monthDay(11, 4), "2026-11-04"],
    ["the lecture's own date", monthDay(10, 7), "2026-10-07"],
    ["a month and day in the new year", monthDay(1, 20), "2027-01-20"],
    ["a month and day that just passed", monthDay(10, 1), null],
    ["a day the month doesn't have", monthDay(11, 31), null],
    ["a weekday that agrees with the date", monthDay(10, 16, "friday"), "2026-10-16"],
    ["a weekday that contradicts the date", monthDay(10, 16, "monday"), null],
  ])("%s", (_, when, expected) => {
    expect(resolveDate(when, WEDNESDAY)).toBe(expected);
  });

  it("crosses a year end by weekday", () => {
    expect(resolveDate(weekday("friday", "next_week"), "2026-12-30")).toBe("2027-01-08");
  });

  it("counts Sunday as the end of its week", () => {
    expect(resolveDate(weekday("friday", "next_week"), "2026-10-11")).toBe("2026-10-16");
  });

  it("rejects shapes that aren't one of the three", () => {
    expect(whenSchema.safeParse({ kind: "next_class" }).success).toBe(false);
    expect(whenSchema.safeParse({ kind: "in", count: -1, unit: "days" }).success).toBe(false);
  });
});

describe("localDate", () => {
  it("is the date on the viewer's clock, not UTC's", () => {
    expect(localDate("2026-10-07T23:30:00Z", "Asia/Tokyo")).toBe("2026-10-08");
    expect(localDate("2026-10-07T01:30:00Z", "America/New_York")).toBe("2026-10-06");
    expect(localDate("2026-10-07T12:00:00Z", "UTC")).toBe("2026-10-07");
  });
});

describe("namesAWeek", () => {
  it.each(["the week of the fourth of january", "Week of Jan 4", "1月4日の週"])("is true for %s, which names no day", (words) => {
    expect(namesAWeek(words)).toBe(true);
  });

  it.each(["Friday next week", "a week from today", "the week after next on Monday", "次の週の月曜日", "再来週の金曜日", "January 4th"])(
    "is false for %s",
    (words) => {
      expect(namesAWeek(words)).toBe(false);
    },
  );
});
