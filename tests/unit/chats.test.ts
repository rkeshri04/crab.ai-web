import { describe, expect, it } from "vitest";
import { formatChatTime, isSendKey } from "@/lib/chat/chats";

const now = Date.parse("2026-01-15T15:00:00Z");

describe("formatChatTime", () => {
  it.each([
    ["2026-01-15T14:59:30Z", "just now"],
    ["2026-01-15T14:55:00Z", "5 minutes ago"],
    ["2026-01-15T12:00:00Z", "3 hours ago"],
    ["2026-01-14T14:00:00Z", "yesterday"],
    ["2026-01-13T14:00:00Z", "2 days ago"],
    ["2026-01-08T14:00:00Z", "last week"],
    ["2025-11-01T14:00:00Z", "2 months ago"],
    ["2024-01-01T14:00:00Z", "2 years ago"],
    ["2027-01-01T00:00:00Z", "just now"],
  ])("%s reads as %s", (iso, expected) => {
    expect(formatChatTime(iso, now)).toBe(expected);
  });
});

describe("isSendKey", () => {
  const enter = { key: "Enter", shiftKey: false, isComposing: false, keyCode: 13 };

  it("is Enter alone", () => {
    expect(isSendKey(enter)).toBe(true);
    expect(isSendKey({ ...enter, shiftKey: true })).toBe(false);
    expect(isSendKey({ ...enter, key: "a" })).toBe(false);
  });

  it("isn't the Enter that confirms an input method's text", () => {
    expect(isSendKey({ ...enter, isComposing: true })).toBe(false);
    expect(isSendKey({ ...enter, keyCode: 229 })).toBe(false);
  });
});
