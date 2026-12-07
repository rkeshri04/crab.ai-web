import { describe, expect, it } from "vitest";
import { addMonths, dayAnnouncement, dayForKey, dayName, monthName, monthWeeks, toCalendar } from "@/lib/planner/calendar";
import type { PlannerItem } from "@/lib/planner/view";

const item = (id: string, values: Partial<PlannerItem> = {}): PlannerItem => ({
  id,
  type: "assignment",
  title: id,
  dueDate: null,
  dueTime: null,
  dateWords: null,
  notes: null,
  suggested: false,
  doneAt: null,
  folderId: null,
  recordingId: null,
  source: null,
  quote: null,
  proposal: null,
  ...values,
});

describe("the weeks of a month", () => {
  const ends = (date: string) => {
    const weeks = monthWeeks(date);
    return { weeks: weeks.length, first: weeks[0][0], last: weeks.at(-1)![6] };
  };

  it("runs Monday to Sunday, into the neighbouring months", () => {
    expect(ends("2026-01-15")).toEqual({ weeks: 5, first: "2025-12-29", last: "2026-02-01" });
    expect(monthWeeks("2026-01-15").every((week) => week.length === 7)).toBe(true);
  });

  it("holds four, five or six of them", () => {
    // February 2027 starts on a Monday and ends on a Sunday.
    expect(ends("2027-02-10")).toEqual({ weeks: 4, first: "2027-02-01", last: "2027-02-28" });
    // August 2026 starts on a Saturday.
    expect(ends("2026-08-31")).toEqual({ weeks: 6, first: "2026-07-27", last: "2026-09-06" });
  });

  it("crosses the end of a year and a leap day", () => {
    expect(ends("2026-12-31")).toEqual({ weeks: 5, first: "2026-11-30", last: "2027-01-03" });
    expect(monthWeeks("2028-02-01").flat()).toContain("2028-02-29");
  });

  it("holds every day once, in order, across a clock change", () => {
    const days = monthWeeks("2026-03-01").flat();
    expect(new Set(days).size).toBe(days.length);
    expect([...days].sort()).toEqual(days);
  });
});

describe("moving between days", () => {
  it("keeps the day of the month, or takes the last one there is", () => {
    expect(addMonths("2026-01-15", 1)).toBe("2026-02-15");
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonths("2026-03-31", -1)).toBe("2026-02-28");
    expect(addMonths("2026-12-31", 1)).toBe("2027-01-31");
    expect(addMonths("2026-01-31", -1)).toBe("2025-12-31");
  });

  it.each([
    ["ArrowLeft", "2025-12-31"],
    ["ArrowRight", "2026-01-02"],
    ["ArrowUp", "2025-12-25"],
    ["ArrowDown", "2026-01-08"],
    ["Home", "2025-12-29"],
    ["End", "2026-01-04"],
    ["PageUp", "2025-12-01"],
    ["PageDown", "2026-02-01"],
  ])("goes with %s from Thursday 1 January 2026", (key, day) => {
    expect(dayForKey("2026-01-01", key)).toBe(day);
  });

  it("leaves other keys alone", () => {
    expect(dayForKey("2026-01-01", "Tab")).toBeNull();
    expect(dayForKey("2026-01-01", "Enter")).toBeNull();
  });
});

describe("what is on the calendar", () => {
  it("puts each item on its day, by time, with what is done last", () => {
    const { byDay, undated } = toCalendar([
      item("done", { dueDate: "2026-01-16", dueTime: "08:00", doneAt: "2026-01-14T00:00:00Z" }),
      item("untimed", { dueDate: "2026-01-16" }),
      item("timed", { dueDate: "2026-01-16", dueTime: "09:00" }),
      item("other", { dueDate: "2026-02-02" }),
      item("finished", { doneAt: "2026-01-14T00:00:00Z" }),
      item("someday"),
    ]);
    expect([...byDay].map(([day, items]) => [day, items.map((i) => i.id)])).toEqual([
      ["2026-01-16", ["timed", "untimed", "done"]],
      ["2026-02-02", ["other"]],
    ]);
    expect(undated.map((i) => i.id)).toEqual(["someday", "finished"]);
  });

  it("reads a day out with its date and how much is on it", () => {
    expect(dayAnnouncement("2026-01-15", [])).toBe("Thursday, January 15, 2026, no items");
    expect(dayAnnouncement("2026-01-15", [item("a")])).toBe("Thursday, January 15, 2026, 1 item");
    expect(dayAnnouncement("2026-01-15", [item("a"), item("b", { suggested: true })])).toBe(
      "Thursday, January 15, 2026, 2 items, 1 suggested",
    );
  });

  it("names the month and day as written, in no time zone", () => {
    expect(monthName("2026-01-01")).toBe("January 2026");
    expect(dayName("2026-12-31")).toBe("Thursday, December 31, 2026");
  });
});
