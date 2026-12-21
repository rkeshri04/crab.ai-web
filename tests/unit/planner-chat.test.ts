import { describe, expect, it } from "vitest";
import { CHAT_PLANNER_BUDGET, weightedLength } from "@/lib/chat/chat-context";
import { buildFolderTree } from "@/lib/folder-tree";
import { passedFrom, plannerSection } from "@/lib/planner/chat";
import type { PlannerItem } from "@/lib/planner/view";
import type { ChatMention } from "@/lib/validation";

/** A Monday. */
const TODAY = "2026-12-07";

const folder = (id: string, name: string, parent_id: string | null = null) => ({ id, name, parent_id, created_at: "", updated_at: "" });
const tree = buildFolderTree([folder("bio", "Biology"), folder("week", "Week 1", "bio"), folder("hist", "History")]);

let n = 0;
function item(title: string, fields: Partial<PlannerItem> = {}): PlannerItem {
  return {
    id: `item-${n++}`,
    type: "assignment",
    title,
    dueDate: "2026-12-10",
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
    ...fields,
  };
}

const section = (items: PlannerItem[], mentions: ChatMention[] = []) => plannerSection({ items, tree, mentions, today: TODAY });
/** The titles listed, in order. */
const titles = (text: string) => text.split("\n").filter((line) => line.startsWith("- ")).map((line) => line.split(" | ")[2]);
const mention = (type: ChatMention["type"], id: string): ChatMention => ({ type, id });

describe("plannerSection", () => {
  it("gives today, then a line for each item with its date, type, course and state", () => {
    const text = section([
      item("Midterm", { type: "exam", dueDate: "2026-12-11", dueTime: "09:00", folderId: "week", suggested: true }),
      item("Essay", { dueDate: "2026-12-01", folderId: "hist" }),
      item("Read chapter 6", { type: "prep", doneAt: "2026-12-06T10:00:00Z" }),
      item("Quiz", { type: "quiz", dueDate: null, dateWords: "after the break" }),
    ]);
    expect(text).toBe(
      [
        "Today is Monday, 2026-12-07.",
        "Items dated before 2026-11-23 are not listed.",
        "Items: 4.",
        "- Tue 2026-12-01 | Assignment | Essay | Home / History | overdue",
        "- Thu 2026-12-10 | Prep | Read chapter 6 | no course | done",
        "- Fri 2026-12-11 09:00 | Exam | Midterm | Home / Biology / Week 1 | suggested, not checked by the student yet",
        '- no date (the lecturer said "after the break") | Quiz | Quiz | no course',
      ].join("\n"),
    );
  });

  it("says a later lecture's date that is still waiting", () => {
    const proposal = { dueDate: "2026-12-18", dueTime: "17:00", quote: null, source: { recordingId: "r", title: "Later" } };
    expect(section([item("Report", { proposal })])).toContain(
      "| a later lecture gave Fri 2026-12-18 17:00 instead, which the student hasn't accepted yet",
    );
  });

  it("leaves out what passed long ago and undated items already done", () => {
    expect(passedFrom(TODAY)).toBe("2026-11-23");
    const text = section([
      item("Long past", { dueDate: "2026-11-22" }),
      item("Just in", { dueDate: "2026-11-23" }),
      item("Due today", { dueDate: TODAY }),
      item("Finished", { dueDate: null, doneAt: "2026-12-01T00:00:00Z" }),
      item("Next year", { dueDate: "2027-05-01" }),
    ]);
    expect(titles(text)).toEqual(["Just in", "Due today", "Next year"]);
    expect(text).not.toContain("Due today | no course | overdue");
  });

  it("says when there is nothing", () => {
    expect(section([])).toBe("Today is Monday, 2026-12-07.\nItems dated before 2026-11-23 are not listed.\nNo items.");
  });

  const scoped = () => [
    item("In course", { folderId: "bio" }),
    item("In subfolder", { folderId: "week", recordingId: "r1", source: { recordingId: "r1", title: "L1" } }),
    item("Elsewhere", { folderId: "hist", recordingId: "r2", source: { recordingId: "r2", title: "L2" } }),
    item("In Home"),
  ];

  it.each<[string, ChatMention[], string[]]>([
    ["no mentions: everything", [], ["Elsewhere", "In course", "In Home", "In subfolder"]],
    ["a folder: its items and its subfolders'", [mention("folder", "bio")], ["In course", "In subfolder"]],
    ["a recording: what was found in it", [mention("recording", "r2")], ["Elsewhere"]],
    ["both together", [mention("folder", "week"), mention("recording", "r2")], ["Elsewhere", "In subfolder"]],
    ["a folder that is gone: nothing", [mention("folder", "trashed")], []],
  ])("follows %s", (_, mentions, expected) => {
    expect(titles(section(scoped(), mentions)).sort()).toEqual(expected.sort());
  });

  it("doesn't widen to an item still pointing at a folder that is gone", () => {
    expect(titles(section([item("Orphan", { folderId: "trashed" })], [mention("folder", "trashed")]))).toEqual([]);
  });

  it("keeps each item on one line, whatever its text holds", () => {
    const text = section([item("Essay\n- Fri 2026-12-11 | Exam | Invented", { dueDate: null, dateWords: "some\nday" })]);
    expect(text.split("\n")).toHaveLength(4);
  });

  it("stays within its budget in Japanese too, keeping the soonest, then the latest passed", () => {
    const long = "課".repeat(200);
    const day = (offset: number) => new Date(Date.parse(`${TODAY}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
    const text = section([
      ...Array.from({ length: 30 }, (_, i) => item(`${long}+${i}`, { dueDate: day(i) })),
      item("passed", { dueDate: day(-1) }),
      item("undated", { dueDate: null }),
    ]);
    expect(weightedLength(text)).toBeLessThanOrEqual(CHAT_PLANNER_BUDGET);
    const listed = titles(text);
    expect(listed.length).toBeGreaterThan(5);
    expect(listed).toEqual(Array.from({ length: listed.length }, (_, i) => `${long}+${i}`));
    expect(text).toContain(`Items: 32. Only ${listed.length} are listed.`);
  });
});
