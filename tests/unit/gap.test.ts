import { describe, expect, it } from "vitest";
import { describeGap, toGap, gapsTitle } from "@/lib/recording/gap";

describe("toGap", () => {
  it("says where in the recording it began and how long it lasted", () => {
    expect(toGap("stall", 10_000, 210_000, 221_600)).toEqual({ cause: "stall", atSeconds: 200, durationSeconds: 12 });
  });

  it("never places a gap before the recording began", () => {
    expect(toGap("sleep", 10_000, 9_000, 69_000).atSeconds).toBe(0);
  });
});

describe("describeGap", () => {
  it("names a recognizer that stopped responding", () => {
    expect(describeGap({ cause: "stall", atSeconds: 200, durationSeconds: 12 })).toBe(
      "About 12 seconds at 03:20: speech recognition stopped responding",
    );
  });

  it("names sleep or a paused page", () => {
    expect(describeGap({ cause: "sleep", atSeconds: 0, durationSeconds: 300 })).toBe(
      "About 5 min at 00:00: the computer slept or the page was paused",
    );
  });

  it("names a failure", () => {
    expect(describeGap({ cause: "outage", atSeconds: 61, durationSeconds: 30 })).toBe(
      "About 30 seconds at 01:01: speech recognition wasn't available",
    );
  });

  it.each([
    [59, "59 seconds"],
    [60, "1 min"],
    [89, "1 min"],
    [90, "2 min"],
    [4_500, "75 min"],
  ])("words %i s as %s", (durationSeconds, length) => {
    expect(describeGap({ cause: "stall", atSeconds: 0, durationSeconds })).toContain(`About ${length} at`);
  });
});

it("says when a phone's page was hidden, which certainly lost speech", () => {
  const away = { cause: "hidden", atSeconds: 60, durationSeconds: 12 } as const;
  expect(describeGap(away)).toBe("About 12 seconds at 01:00: Crab.ai was in the background or the screen was locked");
  expect(gapsTitle([away])).toBe("Part of this recording is missing");
});

describe("gapsTitle", () => {
  const gap = (cause: "sleep" | "stall" | "outage") => ({ cause, atSeconds: 0, durationSeconds: 5 });

  it("only says something may be missing when recognition merely seemed to hang", () => {
    expect(gapsTitle([gap("stall"), gap("stall")])).toBe("Part of this recording may be missing");
  });

  it("says the same after a failure, as nobody may have been speaking", () => {
    expect(gapsTitle([gap("outage")])).toBe("Part of this recording may be missing");
  });

  it("says it is missing once the computer has slept", () => {
    expect(gapsTitle([gap("stall"), gap("sleep")])).toBe("Part of this recording is missing");
  });
});
