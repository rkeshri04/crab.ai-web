import { describe, expect, it } from "vitest";
import { buildFolderTree } from "@/lib/folder-tree";
import {
  daysLeftLabel,
  describeEmptying,
  describeLosingEntry,
  describeRestore,
  describeTrashingFolder,
  restoreResultSchema,
  routeAfterTrashing,
  trashDaysLeft,
  trashSchema,
  type TrashEntry,
} from "@/lib/trash";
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

const folder = (id: string, name: string, parent_id: string | null) => ({ id, name, parent_id, created_at: deletedAt, updated_at: deletedAt });
const tree = buildFolderTree([folder("top", "School", null), folder("mid", "Biology", "top"), folder("low", "Week 1", "mid"), folder("other", "Work", null)]);

const entry = (values: Partial<TrashEntry>): TrashEntry => ({
  kind: "folder",
  id: "id",
  name: "Old",
  deleted_at: deletedAt,
  path: [],
  folder_count: 0,
  recording_count: 0,
  ...values,
});

describe("what the app says", () => {
  it("counts the days left", () => {
    expect([30, 1, 0].map(daysLeftLabel)).toEqual(["30 days left", "1 day left", "Due to be deleted"]);
  });

  it("says what goes to Trash with a folder", () => {
    expect(describeTrashingFolder({ folders: 3, recordings: 5 })).toBe(
      "3 subfolders and 5 recordings will move to Trash with the folder. You can restore them for 30 days.",
    );
    expect(describeTrashingFolder({ folders: 0, recordings: 1 })).toMatch(/^1 recording will move/);
    expect(describeTrashingFolder({ folders: 0, recordings: 0 })).toBe("The folder is empty. It will move to Trash, and you can restore it for 30 days.");
  });

  it("names what is lost when one entry is deleted for good", () => {
    expect(describeLosingEntry(entry({ folder_count: 1, recording_count: 2 }))).toBe(
      "The folder, with 1 subfolder and 2 recordings, will be deleted for good. Their transcripts and AI chats go with them. This can't be undone.",
    );
    expect(describeLosingEntry(entry({}))).toBe("The empty folder will be deleted for good. This can't be undone.");
    expect(describeLosingEntry(entry({ kind: "recording" }))).toMatch(/^The recording, its transcript and its AI chat/);
  });

  it("totals what emptying Trash loses, entries and their contents alike", () => {
    expect(describeEmptying([entry({ folder_count: 2, recording_count: 3 }), entry({ kind: "recording" })])).toBe(
      "3 folders and 4 recordings will be deleted for good, with all transcripts and AI chats. This can't be undone.",
    );
    expect(describeEmptying([entry({})])).toBe("1 folder will be deleted for good. This can't be undone.");
  });

  it("says where a restored item went, and its new name", () => {
    expect(describeRestore("Week 1", { folderId: "mid", name: "Week 1" }, tree)).toBe("Restored “Week 1” to Home / School / Biology.");
    expect(describeRestore("Week 1", { folderId: null, name: "Week 1 (2)" }, tree)).toBe("Restored “Week 1” as “Week 1 (2)” to Home.");
    expect(describeRestore("Note", { folderId: "unknown", name: "Note" }, tree)).toBe("Restored “Note” to its folder.");
  });
});

describe("routeAfterTrashing", () => {
  const recordings = [
    { id: "deep", folder_id: "low" },
    { id: "loose", folder_id: null },
  ];
  const after = (pathname: string, kind: "folder" | "recording", id: string) => routeAfterTrashing(pathname, { kind, id }, tree, recordings);

  it.each([
    ["the deleted folder", "/f/mid", "mid", "/f/top"],
    ["a folder inside it", "/f/low", "mid", "/f/top"],
    ["a recording inside it", "/r/deep", "mid", "/f/top"],
    ["a deleted top-level folder", "/f/low", "top", "/"],
  ])("leaves the page of %s", (_, pathname, id, next) => {
    expect(after(pathname, "folder", id)).toBe(next);
  });

  it("leaves the page of the deleted recording, for its folder or Home", () => {
    expect(after("/r/deep", "recording", "deep")).toBe("/f/low");
    expect(after("/r/loose", "recording", "loose")).toBe("/");
  });

  it.each([
    ["/", "folder", "top"],
    ["/f/top", "folder", "mid"],
    ["/f/other", "folder", "top"],
    ["/r/loose", "folder", "top"],
    ["/trash", "folder", "top"],
    ["/r/loose", "recording", "deep"],
    ["/f/low", "recording", "deep"],
  ] as const)("stays on %s when a %s elsewhere (%s) is deleted", (pathname, kind, id) => {
    expect(after(pathname, kind, id)).toBeNull();
  });
});
