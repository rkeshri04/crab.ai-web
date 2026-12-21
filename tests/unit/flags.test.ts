import { describe, expect, it } from "vitest";
import { isLectureRoutingDisabled, isPlanEnabled } from "@/lib/flags";

describe("isPlanEnabled", () => {
  it("is on only when set to true, in any case", () => {
    expect(isPlanEnabled("TRUE")).toBe(true);
    expect(isPlanEnabled(" true ")).toBe(true);
    for (const off of [undefined, "", "false", "1", "yes"]) expect(isPlanEnabled(off)).toBe(false);
  });
});

describe("isLectureRoutingDisabled", () => {
  it("leaves routing on unless set to true", () => {
    expect(isLectureRoutingDisabled(" TRUE ")).toBe(true);
    for (const on of [undefined, "", "false", "1", "yes"]) expect(isLectureRoutingDisabled(on)).toBe(false);
  });
});
