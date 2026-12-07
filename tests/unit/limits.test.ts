import { describe, expect, it } from "vitest";
import { describeUse, quotaMessage, toPlanUsage, usedPercent } from "@/lib/limits";

describe("quotaMessage", () => {
  it.each([
    ["recordings", /today's recordings\. The limit resets at midnight UTC/],
    ["chat_answers", /today's answers\. The limit resets at midnight UTC/],
    ["recording_answers", /questions about recordings\. The limit resets at midnight UTC/],
    ["summaries", /today's summaries\. The limit resets at midnight UTC/],
    ["planner_scans", /lecture checks for the Planner\. The limit resets at midnight UTC/],
  ] as const)("says what is used up and when it resets (%s)", (metric, message) => {
    expect(quotaMessage(metric, { code: "QU001", details: "day" })).toMatch(message);
  });

  it("says when it is the month that is used up", () => {
    expect(quotaMessage("recordings", { code: "QU001", details: "month" })).toMatch(/this month's recordings.*on the 1st/);
  });

  it("says when it is the app's limit rather than the user's", () => {
    expect(quotaMessage("summaries", { code: "QU002" })).toMatch(/for all users.*midnight UTC/);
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
