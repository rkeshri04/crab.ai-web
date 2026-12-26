import { describe, expect, it } from "vitest";
import { describeUse, localResetTimes, planFeatures, quotaMessage, toPlanUsage, usedPercent } from "@/lib/limits";

describe("quotaMessage", () => {
  // 19:00 in New York, five hours before the UTC day ends.
  const now = new Date("2026-12-12T19:00:00Z");

  it.each([
    ["recordings", /today's recordings\. The limit resets in 5 hours\./],
    ["chat_answers", /today's answers\. The limit resets in 5 hours\./],
    ["recording_answers", /questions about recordings\. The limit resets in 5 hours\./],
    ["summaries", /today's summaries\. The limit resets in 5 hours\./],
    ["planner_scans", /lecture checks for the Planner\. The limit resets in 5 hours\./],
  ] as const)("says what is used up and when it resets (%s)", (metric, message) => {
    expect(quotaMessage(metric, { code: "QU001", details: "day" }, now)).toMatch(message);
  });

  it("says when it is the month that is used up", () => {
    expect(quotaMessage("recordings", { code: "QU001", details: "month" }, now)).toMatch(/this month's recordings.*in 19 days 5 hours\./);
  });

  it("says when it is the app's limit rather than the user's", () => {
    expect(quotaMessage("summaries", { code: "QU002" }, now)).toMatch(/for all users.*in 5 hours\./);
  });

  it.each([
    ["2026-12-12T22:59:00Z", "1 hour 1 minute"],
    ["2026-12-12T23:59:30Z", "1 minute"],
    ["2026-12-12T00:00:00Z", "1 day"],
  ])("counts the time left from %s", (at, left) => {
    expect(quotaMessage("summaries", { code: "QU001", details: "day" }, new Date(at))).toContain(`resets in ${left}.`);
  });

  it("leaves other errors to the caller", () => {
    expect(quotaMessage("recordings", { code: "42501" })).toBeNull();
    expect(quotaMessage("recordings", {})).toBeNull();
  });
});

const row = (metric: string, day_used: number, day_limit: number | null, month_used = day_used, month_limit: number | null = null) => ({
  metric,
  day_used,
  day_limit,
  month_used,
  month_limit,
});

describe("toPlanUsage", () => {
  it("lists what is used and left, in the page's order, with the month only for recordings", () => {
    const usage = toPlanUsage({
      plan: "Free",
      metrics: [row("planner_scans", 3, 30), row("summaries", 20, 20), row("recordings", 2, 10, 40, 150), row("not_shown", 0, 5)],
    });
    expect(usage).toEqual({
      plan: "Free",
      items: [
        {
          metric: "recordings",
          label: "New recordings",
          periods: [
            { name: "Today", used: 2, limit: 10, left: 8 },
            { name: "This month", used: 40, limit: 150, left: 110 },
          ],
        },
        { metric: "summaries", label: "Summaries", periods: [{ name: "Today", used: 20, limit: 20, left: 0 }] },
        { metric: "planner_scans", label: "Lectures checked for the Planner", periods: [{ name: "Today", used: 3, limit: 30, left: 27 }] },
      ],
    });
  });

  const today = (metric: ReturnType<typeof row>) => toPlanUsage({ plan: "P", metrics: [metric] })!.items[0].periods[0];

  it("leaves no more for today than the month has left", () => {
    expect(today(row("recordings", 1, 10, 148, 150)).left).toBe(2);
    expect(today(row("recordings", 0, 10, 150, 150)).left).toBe(0);
    expect(today(row("recordings", 4, null, 100, 150)).left).toBe(50);
  });

  it("never says less than nothing is left, as after moving to a smaller plan", () => {
    expect(today(row("chat_answers", 60, 50)).left).toBe(0);
  });

  it("rejects another shape", () => {
    expect(toPlanUsage(null)).toBeNull();
    expect(toPlanUsage({ plan: "Free" })).toBeNull();
  });
});

describe("planFeatures", () => {
  const plan = {
    id: "plus",
    name: "Plus",
    chat_answers_per_day: 100,
    recording_answers_per_day: null,
    summaries_per_day: 1,
    recordings_per_day: 25,
    recordings_per_month: 400,
    planner_scans_per_day: 0,
  };

  it("writes a line for each limit", () => {
    expect(planFeatures(plan)).toEqual([
      "25 new recordings a day, 400 a month",
      "100 chat answers a day",
      "Unlimited answers about recordings a day",
      "1 summary a day",
      "0 Planner lecture checks a day",
    ]);
  });

  it("leaves out a month without a limit", () => {
    expect(planFeatures({ ...plan, recordings_per_month: null })[0]).toBe("25 new recordings a day");
  });
});

describe("describeUse", () => {
  const period = { name: "Today", used: 3 } as const;

  it("counts against the limit", () => {
    expect(describeUse({ ...period, limit: 10, left: 7 })).toBe("3 of 10 used · 7 left");
  });

  it("says when there is no limit", () => {
    expect(describeUse({ ...period, limit: null, left: null })).toBe("3 used · no limit");
  });

  it("gives what is left when only the month is limited", () => {
    expect(describeUse({ ...period, limit: null, left: 50 })).toBe("3 used · 50 left");
  });
});

describe("localResetTimes", () => {
  const now = new Date("2026-12-12T19:00:00Z");

  it("puts midnight UTC on the viewer's clock, even on another date", () => {
    expect(localResetTimes(now, "America/New_York")).toEqual({ day: "7:00 PM", month: "Dec 31 at 7:00 PM" });
    expect(localResetTimes(now, "Asia/Kolkata")).toEqual({ day: "5:30 AM", month: "Jan 1 at 5:30 AM" });
  });

  it("follows daylight saving", () => {
    expect(localResetTimes(new Date("2027-06-12T12:00:00Z"), "America/New_York").day).toBe("8:00 PM");
  });
});

describe("usedPercent", () => {
  const percent = (used: number, limit: number | null) => usedPercent({ name: "Today", used, limit, left: null });

  it("is the share of the limit that is used, never past full", () => {
    expect(percent(0, 10)).toBe(0);
    expect(percent(2, 10)).toBe(20);
    expect(percent(25, 20)).toBe(100);
    expect(percent(0, 0)).toBe(100);
  });

  it("has nothing to show without a limit", () => {
    expect(percent(3, null)).toBeNull();
  });
});
