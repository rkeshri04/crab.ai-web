import { describe, expect, it } from "vitest";
import { isPlanEnabled } from "@/lib/flags";

describe("isPlanEnabled", () => {
  it("is on only when set to true, in any case", () => {
    expect(isPlanEnabled("TRUE")).toBe(true);
    expect(isPlanEnabled(" true ")).toBe(true);
    for (const off of [undefined, "", "false", "1", "yes"]) expect(isPlanEnabled(off)).toBe(false);
  });
});
