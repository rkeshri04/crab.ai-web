import { describe, expect, it } from "vitest";
import { safeNextPath } from "@/lib/safe-redirect";

describe("safeNextPath", () => {
  it("keeps a path on this site, with its query and hash", () => {
    expect(safeNextPath("/")).toBe("/");
    expect(safeNextPath("/r/123?tab=chat#end")).toBe("/r/123?tab=chat#end");
    expect(safeNextPath("/f/../r/123")).toBe("/r/123");
  });

  it.each([null, undefined, "", "r/123", "https://evil.test", "//evil.test", "/\\evil.test", "/\t/evil.test"])(
    "refuses %j",
    (next) => {
      expect(safeNextPath(next)).toBe("/");
    },
  );

  // Removing the dot segment leaves "//evil.test", which a browser reads as another host.
  it.each([
    "/..//evil.test",
    "/.//evil.test",
    "/a/..//evil.test",
    "/%2e%2e//evil.test",
    "/%2E//evil.test",
    "/.%2e//evil.test",
    "/..///evil.test",
    "/r/..//evil.test?x=1#y",
  ])("refuses %s, which only starts with // once resolved", (next) => {
    expect(safeNextPath(next)).toBe("/");
  });
});
