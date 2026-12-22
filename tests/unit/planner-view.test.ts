import { describe, expect, it, vi } from "vitest";
import { buildFolderTree } from "@/lib/folder-tree";
import { checkLectures } from "@/lib/planner/check";
import {
  applyItemChange,
  dayLabel,
  describeDue,
  hintsByExam,
  itemsInCourse,
  toPlannerData,
  toTimeline,
  type ItemRow,
  type PlannerHint,
  type PlannerItem,
} from "@/lib/planner/view";

const NOW = Date.parse("2026-01-15T15:00:00Z");
const lecture = { title: "Week 1", folder_id: "bio", created_at: "2026-01-12T10:00:00Z", deleted_at: null as string | null };
const trashed = { ...lecture, deleted_at: "2026-01-14T10:00:00Z" };

const itemRow = (values: Partial<ItemRow> = {}): ItemRow => ({
  id: "i1",
  type: "assignment",
  title: "Lab report",
  due_date: "2026-01-16",
  due_time: "17:00:00",
  date_words: "Friday",
  notes: null,
  status: "confirmed",
  done_at: null,
  folder_id: null,
  recording_id: "r1",
  quote: "the lab report is due Friday",
  proposed: null,
  recordings: lecture,
  ...values,
});

const read = (rows: Partial<Parameters<typeof toPlannerData>[0]>) =>
  toPlannerData({ items: [], hints: [], lectures: [], proposing: [], ...rows }, NOW);

const proposed = { due_date: "2026-01-20", due_time: null, quote: "moved to the 20th", recording_id: "r2" };
const proposer = { id: "r2", title: "Week 2", deleted_at: null as string | null };

describe("what the Planner shows", () => {
  it("takes a found item's course from its lecture, and links to it", () => {
    const [item] = read({ items: [itemRow({ folder_id: "other" })] }).items;
    expect(item).toMatchObject({ folderId: "bio", dueTime: "17:00", source: { recordingId: "r1", title: "Week 1" }, suggested: false });
  });

  it("takes an added item's course from the item", () => {
    const row = itemRow({ recording_id: null, recordings: null, folder_id: "chem", quote: null });
    expect(read({ items: [row] }).items[0]).toMatchObject({ folderId: "chem", source: null });
  });

  it("never shows a dismissed item", () => {
    expect(read({ items: [itemRow({ status: "dismissed" })] }).items).toEqual([]);
  });

  it("hides what a lecture in Trash would take with it", () => {
    const data = read({
      items: [itemRow({ id: "suggestion", status: "suggested", recordings: trashed }), itemRow({ recordings: trashed })],
      hints: [{ id: "h", text: "Cells", quote: "cells are on it", recording_id: "r1", recordings: trashed }],
    });
    expect(data.items.map((item) => item.id)).toEqual(["i1"]);
    // The confirmed one stays, in its course, without the quote and link.
    expect(data.items[0]).toMatchObject({ quote: null, source: null, folderId: "bio", recordingId: "r1" });
    expect(data.hints).toEqual([]);
  });

  it("shows a proposed date with the lecture that gave it", () => {
    const [item] = read({ items: [itemRow({ proposed })], proposing: [proposer] }).items;
    expect(item.proposal).toEqual({
      dueDate: "2026-01-20",
      dueTime: null,
      quote: "moved to the 20th",
      source: { recordingId: "r2", title: "Week 2" },
    });
  });

  it.each([
    ["its lecture is in Trash", proposed, [{ ...proposer, deleted_at: "2026-01-14T10:00:00Z" }]],
    ["the item already says it", { ...proposed, due_date: "2026-01-16", due_time: "17:00:00" }, [proposer]],
    ["it is malformed", { ...proposed, due_date: "soon" }, [proposer]],
  ])("shows no proposal when %s", (_, value, proposing) => {
    expect(read({ items: [itemRow({ proposed: value })], proposing }).items[0].proposal).toBeNull();
  });

  it("counts lectures being checked apart from those still to check, oldest first", () => {
    const scan = (minutesAgo: number, finished = false) => ({
      started_at: new Date(NOW - minutesAgo * 60_000).toISOString(),
      finished_at: finished ? new Date(NOW).toISOString() : null,
    });
    const data = read({
      lectures: [
        { id: "new", planner_scans: null },
        { id: "running", planner_scans: scan(1) },
        { id: "done", planner_scans: scan(60, true) },
        { id: "cut off", planner_scans: scan(6) },
      ],
    });
    expect(data.unchecked).toEqual(["cut off", "new"]);
    expect(data.checking).toBe(1);
  });
});

const item = (values: Partial<PlannerItem> = {}): PlannerItem => ({
  id: "i",
  type: "assignment",
  title: "Task",
  dueDate: null,
  dueTime: null,
  dateWords: null,
  notes: null,
  suggested: false,
  doneAt: null,
  folderId: null,
  recordingId: null,
  source: null,
  quote: null,
  proposal: null,
  ...values,
});

describe("the timeline", () => {
  // 2026-01-15 is a Thursday.
  const groupsOf = (today: string, dates: (string | null)[]) =>
    toTimeline(
      dates.map((dueDate, i) => item({ id: String(i), dueDate })),
      today,
    ).groups.map((group) => [group.key, group.items.map((i) => i.dueDate)]);

  it("groups by the week, which ends on Sunday", () => {
    const dates = [null, "2026-02-01", "2026-01-26", "2026-01-25", "2026-01-19", "2026-01-18", "2026-01-15", "2026-01-14"];
    expect(groupsOf("2026-01-15", dates)).toEqual([
      ["overdue", ["2026-01-14"]],
      ["this_week", ["2026-01-15", "2026-01-18"]],
      ["next_week", ["2026-01-19", "2026-01-25"]],
      ["later", ["2026-01-26", "2026-02-01"]],
      ["no_date", [null]],
    ]);
  });

  it("holds across the end of a year, and on a Sunday", () => {
    expect(groupsOf("2026-12-31", ["2027-01-03", "2027-01-04"])).toEqual([
      ["this_week", ["2027-01-03"]],
      ["next_week", ["2027-01-04"]],
    ]);
    expect(groupsOf("2026-01-18", ["2026-01-18", "2026-01-19"])).toEqual([
      ["this_week", ["2026-01-18"]],
      ["next_week", ["2026-01-19"]],
    ]);
  });

  it("orders a day by time, and keeps what is done apart, latest first", () => {
    const { groups, done } = toTimeline(
      [
        item({ id: "untimed", dueDate: "2026-01-16" }),
        item({ id: "timed", dueDate: "2026-01-16", dueTime: "09:00" }),
        item({ id: "first", dueDate: "2026-01-01", doneAt: "2026-01-02T00:00:00Z" }),
        item({ id: "last", doneAt: "2026-01-03T00:00:00Z" }),
      ],
      "2026-01-15",
    );
    expect(groups.flatMap((group) => group.items.map((i) => i.id))).toEqual(["timed", "untimed"]);
    expect(done.map((i) => i.id)).toEqual(["last", "first"]);
  });
});

const tree = buildFolderTree([
  { id: "bio", name: "Biology", parent_id: null, created_at: "", updated_at: "" },
  { id: "lab", name: "Lab", parent_id: "bio", created_at: "", updated_at: "" },
  { id: "history", name: "History", parent_id: null, created_at: "", updated_at: "" },
]);

describe("a change shown before it is saved", () => {
  const items = [item({ id: "a", suggested: true }), item({ id: "b" })];

  it("ticks and unticks one item", () => {
    const doneAt = "2026-01-15T15:00:00Z";
    const ticked = applyItemChange(items, { itemId: "b", doneAt });
    expect(ticked.map((i) => i.doneAt)).toEqual([null, doneAt]);
    expect(applyItemChange(ticked, { itemId: "b", doneAt: null })[1].doneAt).toBeNull();
    expect(items[1].doneAt).toBeNull();
  });

  it("confirms a suggestion, or takes a dismissed one away", () => {
    expect(applyItemChange(items, { itemId: "a", status: "confirmed" })[0].suggested).toBe(false);
    expect(applyItemChange(items, { itemId: "a", status: "dismissed" }).map((i) => i.id)).toEqual(["b"]);
  });
});

describe("an edit shown before the items are read again", () => {
  it("changes what was saved and confirms a suggestion", () => {
    const items = [item({ id: "a", suggested: true, doneAt: "2026-01-14T10:00:00Z" }), item({ id: "b" })];
    const [edited, other] = applyItemChange(items, { itemId: "a", edit: { title: "New", dueDate: "2026-02-01" } });
    expect(edited).toEqual({ ...items[0], title: "New", dueDate: "2026-02-01", suggested: false });
    expect(other).toBe(items[1]);
  });
});

describe("a proposed date answered before it is saved", () => {
  const proposal = { dueDate: "2026-01-30", dueTime: null, quote: null, source: { recordingId: "r2", title: "Week 2" } };
  const items = [item({ id: "a", suggested: true, dueDate: "2026-01-23", dueTime: "09:00", proposal })];
  const answer = (accept: boolean) => applyItemChange(items, { itemId: "a", accept })[0];

  it("takes the new date, keeping a time the proposal doesn't give", () => {
    expect(answer(true)).toMatchObject({ dueDate: "2026-01-30", dueTime: "09:00", proposal: null, suggested: false });
  });

  it("keeps the old date", () => {
    expect(answer(false)).toMatchObject({ dueDate: "2026-01-23", proposal: null, suggested: false });
  });
});

describe("the course filter", () => {
  it("includes subfolders", () => {
    const items = ["bio", "lab", "history", null].map((folderId) => item({ id: String(folderId), folderId }));
    expect(itemsInCourse(items, tree, "bio").map((i) => i.id)).toEqual(["bio", "lab"]);
    expect(itemsInCourse(items, tree, null)).toHaveLength(4);
  });
});

const exam = (id: string, values: Partial<PlannerItem> = {}) => item({ id, type: "exam", folderId: "bio", ...values });
const hint = (id: string, values: Partial<PlannerHint> = {}): PlannerHint => ({
  id,
  text: id,
  quote: id,
  folderId: "bio",
  source: { recordingId: "r1", title: "Week 1" },
  heardAt: "2026-01-12T10:00:00Z",
  ...values,
});
const hintsOf = (items: PlannerItem[], hints: PlannerHint[], timeZone = "UTC") =>
  Object.fromEntries([...hintsByExam(items, hints, tree, timeZone)].map(([id, list]) => [id, list.map((h) => h.id)]));

describe("which exam a hint belongs to", () => {
  const midterm = exam("midterm", { dueDate: "2026-02-01" });
  const final = exam("final", { dueDate: "2026-04-01" });

  it("is the next one after it was said", () => {
    const later = hint("late", { heardAt: "2026-02-02T10:00:00Z" });
    expect(hintsOf([final, midterm], [hint("early"), later])).toEqual({ midterm: ["early"], final: ["late"] });
  });

  it("counts the day on the viewer's clock", () => {
    // 2 February in UTC, still the day of the midterm in New York.
    const evening = hint("evening", { heardAt: "2026-02-02T01:00:00Z" });
    expect(hintsOf([midterm, final], [evening], "America/New_York")).toEqual({ midterm: ["evening"] });
  });

  it("is an undated one when no date is ahead", () => {
    const later = hint("late", { heardAt: "2026-05-01T10:00:00Z" });
    expect(hintsOf([midterm, exam("retake")], [later])).toEqual({ retake: ["late"] });
  });

  it("is of the same course, subfolders included", () => {
    const hints = [hint("sub", { folderId: "lab" }), hint("other", { folderId: "history" }), hint("home", { folderId: null })];
    expect(hintsOf([midterm], hints)).toEqual({ midterm: ["sub"] });
    // And not the other way round.
    expect(hintsOf([exam("lab exam", { folderId: "lab" })], [hint("parent")])).toEqual({});
  });

  it("is only from the same lecture in Home", () => {
    const unfiled = exam("unfiled", { folderId: null, recordingId: "r1" });
    const hints = [hint("same", { folderId: null }), hint("another", { folderId: null, source: { recordingId: "r9", title: "x" } })];
    expect(hintsOf([unfiled], hints)).toEqual({ unfiled: ["same"] });
  });

  it("is never a quiz", () => {
    expect(hintsOf([item({ id: "quiz", type: "quiz", folderId: "bio" })], [hint("h")])).toEqual({});
  });
});

describe("dates as words", () => {
  it("names another year", () => {
    expect(dayLabel("2026-01-16", "2026-01-15")).toEqual({ weekday: "Fri", day: "Jan 16" });
    expect(dayLabel("2027-01-04", "2026-12-31").day).toBe("Jan 4, 2027");
  });

  it("writes the date and time as they are, in no time zone", () => {
    expect(describeDue("2026-01-16", "17:00")).toBe("Fri, Jan 16, 2026 at 5:00 PM");
    expect(describeDue("2026-01-16", "00:05")).toBe("Fri, Jan 16, 2026 at 12:05 AM");
    expect(describeDue(null, null)).toBe("No date");
  });
});

describe("Check now", () => {
  const run = async (results: (string | null)[]) => {
    const check = vi.fn(async (id: string) => results[Number(id)]);
    const failure = await checkLectures(
      results.map((_, i) => String(i)),
      check,
    );
    return { checked: check.mock.calls.length, failure };
  };

  it("goes on past one lecture that fails, and says why", async () => {
    expect(await run([null, "no", null])).toEqual({ checked: 3, failure: "no" });
  });

  it("stops after two failures in a row", async () => {
    expect(await run(["a", "b", null, null])).toEqual({ checked: 2, failure: "b" });
  });

  it("stops when told to", async () => {
    const check = vi.fn(async () => null);
    await checkLectures(["1", "2"], check, { stopped: () => check.mock.calls.length > 0 });
    expect(check).toHaveBeenCalledOnce();
  });
});
