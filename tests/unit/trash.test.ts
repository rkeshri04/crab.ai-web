import { describe, expect, it } from "vitest";
import { restoreResultSchema, trashDaysLeft, trashSchema } from "@/lib/trash";
import { TRASH_DAYS } from "@/lib/validation";

const DAY_MS = 86_400_000;
const deletedAt = "2026-01-12T19:30:00.123456+00:00";
const after = (days: number) => new Date(Date.parse(deletedAt) + days * DAY_MS);

describe("trashDaysLeft", () => {
  it.each([
    [0, 30],
    [0.5, 30],
    [1, 29],
    [29, 1],
    [29.99, 1],
    [30, 0],
    [31, 0], // due, but the daily cleanup hasn't run yet
  ])("%d days after deleting, %i are left", (days, left) => {
    expect(trashDaysLeft(deletedAt, after(days))).toBe(left);
  });

  it("never promises more than the retention period", () => {
    expect(trashDaysLeft(deletedAt, after(-2))).toBe(TRASH_DAYS);
  });
});

describe("get_trash shape", () => {
  const entry = {
    kind: "folder",
    id: "a1000000-0000-4000-8000-000000000001",
    name: "Week 1",
    deleted_at: deletedAt,
    path: ["Biology"],
    folder_count: 2,
    recording_count: 5,
  };

  it("accepts an empty Trash and its entries", () => {
    expect(trashSchema.parse([])).toEqual([]);
    expect(trashSchema.parse([entry, { ...entry, kind: "recording", path: [] }])).toHaveLength(2);
  });

  it.each([
    ["an unknown kind", { ...entry, kind: "chunk" }],
    ["a missing path", { ...entry, path: undefined }],
    ["a count sent as text", { ...entry, folder_count: "2" }],
  ])("rejects %s", (_, bad) => {
    expect(trashSchema.safeParse([bad]).success).toBe(false);
  });

  it("reads where a restore landed, Home included", () => {
    expect(restoreResultSchema.parse({ folder_id: null, name: "Week 1 (2)" })).toEqual({ folder_id: null, name: "Week 1 (2)" });
    expect(restoreResultSchema.safeParse({ name: "Week 1" }).success).toBe(false);
  });
});
