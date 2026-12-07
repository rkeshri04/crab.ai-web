import { describe, expect, it } from "vitest";
import { MAX_UPCOMING, matchScan, toExistingItems, upcomingItems, type ExistingItem, type PlannerRow } from "@/lib/planner/match";
import type { ScanItem } from "@/lib/planner/result";

const BIO = "folder-bio";
const HISTORY = "folder-history";
const lecture = { recordingId: "new-lecture", folderId: BIO, recordedAt: "2026-10-07T10:00:00+00:00" };

const found = (over: Partial<ScanItem> = {}): ScanItem => ({
  type: "exam",
  title: "Midterm",
  quote: "the midterm is on October sixteenth",
  dateWords: "October sixteenth",
  dueDate: "2026-10-16",
  dueTime: null,
  sameAs: null,
  ...over,
});

const old = (over: Partial<ExistingItem> = {}): ExistingItem => ({
  id: "old",
  type: "exam",
  title: "Midterm",
  dueDate: "2026-10-16",
  dueTime: null,
  folderId: BIO,
  dismissed: false,
  recordingId: "old-lecture",
  quote: "we have a midterm",
  heardAt: Date.parse("2026-10-01T10:00:00Z"),
  ...over,
});

const match = (items: ScanItem[], existing: ExistingItem[], over: Partial<typeof lecture> = {}) =>
  matchScan(items, existing, existing, { ...lecture, ...over });

describe("matchScan: nothing is added twice", () => {
  it("knows an item of the same course, type and date, whatever it is called", () => {
    expect(match([found({ title: "Mid-semester test" })], [old()])).toEqual({ items: [], proposals: [] });
  });

  it.each([
    ["another course", old({ folderId: HISTORY })],
    ["another type", old({ type: "quiz" })],
    ["another date", old({ dueDate: "2026-10-23", title: "Final" })],
  ])("adds one of %s", (_, existing) => {
    expect(match([found()], [existing]).items).toHaveLength(1);
  });

  it("keeps a dismissed item dismissed, also when the model says its date moved", () => {
    const dismissed = old({ dismissed: true });
    expect(match([found()], [dismissed])).toEqual({ items: [], proposals: [] });
    expect(match([found({ sameAs: 1, dueDate: "2026-10-23" })], [dismissed])).toEqual({ items: [], proposals: [] });
  });

  it("lets each existing item stand for one found item", () => {
    const report = found({ type: "assignment", title: "Lab report" });
    const problems = found({ type: "assignment", title: "Problem set" });
    const existing = [old({ type: "assignment", title: "Lab report" })];
    // The one with the same name takes it, whichever comes first.
    expect(match([problems, report], existing).items).toEqual([problems]);
  });

  it("without a folder, also asks the names to agree", () => {
    const essay = found({ type: "assignment", title: "History essay" });
    const loose = old({ type: "assignment", title: "Lab report", folderId: null });
    expect(match([essay], [loose], { folderId: null as never }).items).toEqual([essay]);
    expect(match([essay], [{ ...loose, title: "essay" }], { folderId: null as never }).items).toEqual([]);
  });

  it("knows an undated item by its name", () => {
    const reading = found({ type: "prep", title: "Read chapter 6", dueDate: null, dateWords: null });
    const same = old({ type: "prep", title: "read chapter 6.", dueDate: null });
    expect(match([reading], [same]).items).toEqual([]);
    expect(match([reading], [{ ...same, title: "Bring a calculator" }]).items).toEqual([reading]);
  });
});

describe("matchScan: a moved date is proposed", () => {
  const moved = found({ sameAs: 1, dueDate: "2026-10-23", dateWords: "October twenty third", dueTime: "09:00" });

  it("for the item the model names, even from another course", () => {
    expect(match([moved], [old({ folderId: HISTORY })])).toEqual({
      items: [],
      proposals: [{ itemId: "old", quote: moved.quote, dateWords: "October twenty third", dueDate: "2026-10-23", dueTime: "09:00" }],
    });
  });

  it("for an undated item that now has a date", () => {
    expect(match([moved], [old({ dueDate: null })]).proposals).toHaveLength(1);
  });

  it("for a new time, but not for one that wasn't said", () => {
    const existing = [old({ dueTime: "13:00" })];
    expect(match([found({ dueTime: "09:00" })], existing).proposals).toHaveLength(1);
    expect(match([found()], existing).proposals).toEqual([]);
  });

  it("not without a new date", () => {
    expect(match([found({ sameAs: 1, dueDate: null })], [old()])).toEqual({ items: [], proposals: [] });
  });

  it("not from a lecture older than what the item says", () => {
    const newer = old({ heardAt: Date.parse("2026-10-08T10:00:00Z") });
    expect(match([moved], [newer])).toEqual({ items: [], proposals: [] });
  });
});

describe("matchScan: scanning a lecture again", () => {
  // The user moved the date of what this lecture had said.
  const edited = old({ recordingId: lecture.recordingId, dueDate: "2026-10-20", quote: "the midterm is on October sixteenth", title: "Bio midterm", heardAt: Date.parse(lecture.recordedAt) });

  it("neither adds it again nor proposes the date it already had", () => {
    expect(match([found()], [edited])).toEqual({ items: [], proposals: [] });
  });

  it("proposes what was said since", () => {
    const later = found({ sameAs: 1, quote: "actually the midterm moves to the twenty third", dueDate: "2026-10-23" });
    expect(match([later], [edited]).proposals).toHaveLength(1);
  });

  it("keeps two items of one sentence apart", () => {
    const quote = "read chapter 6 and bring a calculator on Friday";
    const read = found({ type: "prep", title: "Read chapter 6", quote });
    const bring = found({ type: "prep", title: "Bring a calculator", quote });
    const dismissed = old({ type: "prep", title: "Bring a calculator", quote, recordingId: lecture.recordingId, dismissed: true });
    expect(match([read, bring], [dismissed]).items).toEqual([read]);
  });
});

describe("toExistingItems", () => {
  const row = (over: Partial<PlannerRow> = {}): PlannerRow => ({
    id: "row",
    type: "exam",
    title: "Midterm",
    due_date: "2026-10-16",
    due_time: "17:00:00",
    status: "confirmed",
    folder_id: null,
    recording_id: "other",
    quote: "q",
    proposed: null,
    created_at: "2026-10-09T10:00:00+00:00",
    recordings: { folder_id: BIO, created_at: "2026-10-01T10:00:00+00:00", deleted_at: null },
    ...over,
  });
  const read = (over: Partial<PlannerRow>) => toExistingItems([row(over)], "this");

  it("takes the course and age from the item's lecture", () => {
    expect(read({})[0]).toMatchObject({ folderId: BIO, dueTime: "17:00", heardAt: Date.parse("2026-10-01T10:00:00Z") });
  });

  it("takes them from the item itself when it has no lecture", () => {
    const [manual] = read({ recording_id: null, recordings: null, folder_id: HISTORY });
    expect(manual).toMatchObject({ folderId: HISTORY, heardAt: Date.parse("2026-10-09T10:00:00Z") });
  });

  it("counts a waiting proposal as newer news", () => {
    const [item] = toExistingItems([row({ proposed: { recording_id: "later" } })], "this", new Map([["later", "2026-10-05T10:00:00+00:00"]]));
    expect(item.heardAt).toBe(Date.parse("2026-10-05T10:00:00Z"));
  });

  it("leaves out the suggestions this scan replaces", () => {
    const own = { status: "suggested", recording_id: "this" };
    expect(read(own)).toEqual([]);
    expect(read({ ...own, proposed: { recording_id: "this" } })).toEqual([]);
    // Another lecture's proposal keeps it.
    expect(read({ ...own, proposed: { recording_id: "other" } })).toHaveLength(1);
    expect(read({ status: "confirmed", recording_id: "this" })).toHaveLength(1);
  });

  it("leaves out suggestions hidden in Trash, but not confirmed items", () => {
    const trashed = { folder_id: null, created_at: "2026-10-01T10:00:00+00:00", deleted_at: "2026-10-02T10:00:00+00:00" };
    expect(read({ status: "suggested", recordings: trashed })).toEqual([]);
    expect(read({ status: "confirmed", recordings: trashed })).toHaveLength(1);
  });
});

describe("upcomingItems", () => {
  it("shows this course first and no more than the worker takes", () => {
    const existing = Array.from({ length: MAX_UPCOMING + 5 }, (_, i) => old({ id: `${i}`, folderId: i < MAX_UPCOMING + 3 ? HISTORY : BIO }));
    const listed = upcomingItems(existing, BIO);
    expect(listed).toHaveLength(MAX_UPCOMING);
    expect(listed.slice(0, 3).map((i) => i.id)).toEqual([`${MAX_UPCOMING + 3}`, `${MAX_UPCOMING + 4}`, "0"]);
  });
});
