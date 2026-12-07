import { describe, expect, it } from "vitest";
import {
  aiChatRequestSchema,
  appendChunksSchema,
  createFolderSchema,
  deleteFolderSchema,
  deleteForeverSchema,
  deleteRecordingSchema,
  editPlannerItemSchema,
  finalizeRecordingSchema,
  newPlannerItemSchema,
  reviewPlannerItemSchema,
  scanRecordingSchema,
  folderNameSchema,
  idSchema,
  MAX_CHUNK_INDEX,
  moveFolderSchema,
  moveRecordingSchema,
  newRecordingSchema,
  parseChatMessages,
  renameFolderSchema,
  restoreFromTrashSchema,
} from "@/lib/validation";

const folderId = "a1000000-0000-4000-8000-000000000001";

describe("folderNameSchema", () => {
  it("trims the name", () => expect(folderNameSchema.parse("  Lectures  ")).toBe("Lectures"));

  it.each([
    ["", "Enter a folder name."],
    ["   ", "Enter a folder name."],
    ["x".repeat(101), "Folder name must be at most 100 characters."],
    [42, "Enter a folder name."],
  ])("rejects %j", (input, message) => {
    const result = folderNameSchema.safeParse(input);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(message);
  });

  it("accepts exactly 100 characters (the database limit)", () => {
    expect(folderNameSchema.safeParse("x".repeat(100)).success).toBe(true);
  });
});

describe("folder change schemas", () => {
  const recordingId = "a2000000-0000-4000-8000-000000000001";

  it("create trims the name and accepts a parent or the top level", () => {
    expect(createFolderSchema.parse({ name: " Week 1 ", parentId: folderId })).toEqual({ name: "Week 1", parentId: folderId });
    expect(createFolderSchema.parse({ name: "Week 1", parentId: null }).parentId).toBeNull();
  });

  it("rename trims the name", () => {
    expect(renameFolderSchema.parse({ folderId, name: " Week 2 " })).toEqual({ folderId, name: "Week 2" });
  });

  it("moves accept the top level as a destination", () => {
    expect(moveFolderSchema.safeParse({ folderId, parentId: null }).success).toBe(true);
    expect(moveRecordingSchema.safeParse({ recordingId, folderId: null }).success).toBe(true);
  });

  it.each([
    ["create without a name", createFolderSchema, { name: " ", parentId: null }],
    // A destination left out is a mistake, not a request for the top level.
    ["create without a parent", createFolderSchema, { name: "A" }],
    ["create with only a name", createFolderSchema, "A"],
    ["create under a bad id", createFolderSchema, { name: "A", parentId: "x" }],
    ["rename a bad id", renameFolderSchema, { folderId: "x", name: "A" }],
    ["rename to a long name", renameFolderSchema, { folderId, name: "x".repeat(101) }],
    ["move without a destination", moveFolderSchema, { folderId }],
    ["move the top level", moveFolderSchema, { folderId: null, parentId: folderId }],
    ["move a recording without a destination", moveRecordingSchema, { recordingId }],
    ["move a recording to a bad id", moveRecordingSchema, { recordingId, folderId: "x" }],
    ["delete without an id", deleteFolderSchema, {}],
  ])("rejects: %s", (_, schema, input) => {
    expect(schema.safeParse(input).success).toBe(false);
  });
});

describe("newRecordingSchema", () => {
  it("accepts a valid recording and trims the title", () => {
    expect(newRecordingSchema.parse({ title: " Q3 Review ", language: "ja", folderId })).toEqual({ title: "Q3 Review", language: "ja", folderId });
  });

  it("allows no folder", () => {
    expect(newRecordingSchema.safeParse({ title: "T", language: "en", folderId: null }).success).toBe(true);
  });

  it.each([
    [{ title: "", language: "en", folderId }, "Enter a recording title."],
    [{ title: "x".repeat(201), language: "en", folderId }, "Title must be at most 200 characters."],
    [{ title: "T", language: "hi", folderId }, "Choose a supported language."],
    [{ title: "T", language: "en", folderId: "../etc" }, "Invalid id."],
  ])("rejects %j", (input, message) => {
    const result = newRecordingSchema.safeParse(input);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(message);
  });

  it("drops fields it doesn't know (e.g. a forged user_id)", () => {
    const parsed = newRecordingSchema.parse({ title: "T", language: "en", folderId: null, user_id: "someone-else" });
    expect(parsed).not.toHaveProperty("user_id");
  });
});

describe("idSchema", () => {
  it.each([folderId, "00000000-0000-4000-8000-000000000000"])("accepts %s", (id) => expect(idSchema.safeParse(id).success).toBe(true));
  it.each(["not-an-id", "", "a1000000-0000-4000-8000-00000000000g"])("rejects %j", (id) => expect(idSchema.safeParse(id).success).toBe(false));
});

describe("parseChatMessages", () => {
  it("keeps a well-formed conversation", () => {
    const messages = [
      { role: "user", message: "Summarize" },
      { role: "assistant", message: "### Summary" },
    ];
    expect(parseChatMessages(messages)).toEqual(messages);
  });

  it.each([null, undefined, "text", [{ role: "system", message: "x" }], [{ role: "user" }]])("treats %j as no conversation", (value) => {
    expect(parseChatMessages(value)).toEqual([]);
  });
});

describe("Trash schemas", () => {
  it.each([
    ["delete recording", deleteRecordingSchema, { recordingId: folderId }],
    ["restore", restoreFromTrashSchema, { entryId: folderId }],
    ["delete forever", deleteForeverSchema, { entryId: folderId }],
  ])("%s takes an id", (_, schema, input) => {
    expect(schema.parse(input)).toEqual(input);
  });

  it.each([
    ["delete recording without an id", deleteRecordingSchema, {}],
    ["delete recording with only an id", deleteRecordingSchema, folderId],
    ["restore with a bad id", restoreFromTrashSchema, { entryId: "x" }],
    // Leaving the id out must never read as "everything".
    ["delete forever without an id", deleteForeverSchema, {}],
    ["delete forever with a null id", deleteForeverSchema, { entryId: null }],
  ])("rejects %s", (_, schema, input) => {
    expect(schema.safeParse(input).success).toBe(false);
  });
});

describe("finalizeRecordingSchema", () => {
  const recordingId = "a2000000-0000-4000-8000-000000000001";
  const chunk = (i: number) => ({ chunk_index: i, transcript: `part ${i}`, start_time: 0, end_time: 30 });

  it("accepts a normal session", () => {
    expect(finalizeRecordingSchema.safeParse({ recordingId, seconds: 95, chunks: [chunk(0), chunk(1)] }).success).toBe(true);
  });

  it("accepts a session with no text", () => {
    expect(finalizeRecordingSchema.safeParse({ recordingId, seconds: 3, chunks: [] }).success).toBe(true);
  });

  it.each([
    ["a bad id", { recordingId: "x", seconds: 1, chunks: [] }],
    ["negative seconds", { recordingId, seconds: -1, chunks: [] }],
    ["over a day", { recordingId, seconds: 86_401, chunks: [] }],
    ["fractional seconds", { recordingId, seconds: 1.5, chunks: [] }],
    ["a duplicate chunk index", { recordingId, seconds: 1, chunks: [chunk(0), chunk(0)] }],
    ["an oversized chunk", { recordingId, seconds: 1, chunks: [{ ...chunk(0), transcript: "x".repeat(200_001) }] }],
    ["too many chunks", { recordingId, seconds: 1, chunks: Array.from({ length: 5001 }, (_, i) => chunk(i)) }],
  ])("rejects %s", (_, input) => {
    expect(finalizeRecordingSchema.safeParse(input).success).toBe(false);
  });
});

describe("aiChatRequestSchema", () => {
  it("trims the message", () => {
    expect(aiChatRequestSchema.parse({ recordingId: folderId, message: "  Hi  " }).message).toBe("Hi");
  });

  it.each([
    [{ recordingId: folderId, message: "   " }],
    [{ recordingId: folderId, message: "x".repeat(2001) }],
    [{ recordingId: "nope", message: "Hi" }],
    [{ recordingId: folderId }],
  ])("rejects %j", (input) => expect(aiChatRequestSchema.safeParse(input).success).toBe(false));

  it("ignores a client-supplied transcript or history", () => {
    const parsed = aiChatRequestSchema.parse({ recordingId: folderId, message: "Hi", transcript: "fake", history: [] });
    expect(parsed).toEqual({ recordingId: folderId, message: "Hi" });
  });
});

describe("appendChunksSchema", () => {
  const chunk = (chunk_index: number) => ({ chunk_index, transcript: "t", start_time: 0, end_time: 5 });
  const parse = (chunks: unknown[]) => appendChunksSchema.safeParse({ recordingId: folderId, chunks });

  it("accepts chunk indexes of a day-long recording", () => {
    expect(parse([chunk(0), chunk(MAX_CHUNK_INDEX)]).success).toBe(true);
  });

  it.each([
    ["no chunks", []],
    ["a repeated index", [chunk(1), chunk(1)]],
    ["an index past the limit", [chunk(MAX_CHUNK_INDEX + 1)]],
  ])("rejects %s", (_, chunks) => {
    expect(parse(chunks).success).toBe(false);
  });
});

const recordingId = "d4000000-0000-4000-8000-000000000004";

describe("the time zone sent on saving", () => {
  const save = (timeZone: unknown) => finalizeRecordingSchema.parse({ recordingId, seconds: 1, chunks: [], timeZone });

  it("is kept when it is a real one", () => {
    expect(save("Asia/Tokyo").timeZone).toBe("Asia/Tokyo");
  });

  it.each(["Mars/Olympus", "", 7, null, "x".repeat(101)])("never stops a save (%s)", (timeZone) => {
    expect(save(timeZone).timeZone).toBeUndefined();
  });

  it("is required to scan a recording", () => {
    expect(scanRecordingSchema.safeParse({ recordingId }).success).toBe(false);
    expect(scanRecordingSchema.safeParse({ recordingId, timeZone: "Mars/Olympus" }).success).toBe(false);
    expect(scanRecordingSchema.safeParse({ recordingId, timeZone: "Europe/London" }).success).toBe(true);
  });
});

describe("Planner item schemas", () => {
  const item = { type: "exam", title: " Midterm ", dueDate: "2026-10-16", dueTime: "17:00", notes: "  ", folderId: null };

  it("trims, and reads blank notes as none", () => {
    expect(newPlannerItemSchema.parse(item)).toEqual({ ...item, title: "Midterm", notes: null });
  });

  it.each([
    ["another type", { type: "meeting" }],
    ["no title", { title: " " }],
    ["a long title", { title: "x".repeat(201) }],
    ["an impossible date", { dueDate: "2026-02-30" }],
    ["a time with seconds", { dueTime: "17:00:00" }],
    ["a time without a date", { dueDate: null }],
    ["long notes", { notes: "x".repeat(2001) }],
    ["a bad course", { folderId: "nope" }],
  ])("refuses %s", (_, change) => {
    expect(newPlannerItemSchema.safeParse({ ...item, ...change }).success).toBe(false);
    expect(editPlannerItemSchema.safeParse({ ...item, ...change, itemId: recordingId }).success).toBe(false);
  });

  it("names the item being edited or reviewed", () => {
    expect(editPlannerItemSchema.safeParse(item).success).toBe(false);
    expect(reviewPlannerItemSchema.safeParse({ itemId: recordingId, status: "dismissed" }).success).toBe(true);
    // Only a scan suggests.
    expect(reviewPlannerItemSchema.safeParse({ itemId: recordingId, status: "suggested" }).success).toBe(false);
  });
});
