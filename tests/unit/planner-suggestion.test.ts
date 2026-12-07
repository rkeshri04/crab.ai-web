import { describe, expect, it } from "vitest";
import { buildFolderTree } from "@/lib/folder-tree";
import { MAX_SUGGESTIONS } from "@/lib/planner/result";
import {
  matchSuggestions,
  splitSuggestions,
  suggestionFolder,
  SUGGESTION_CLOSE,
  SUGGESTION_OPEN,
  type PlannerSuggestion,
} from "@/lib/planner/suggestion";
import type { PlannerItem } from "@/lib/planner/view";

const fields = { type: "exam", title: "Midterm", date: "2026-10-16", time: "09:00", source: 1, course: "Home / Biology" };
const block = (over: object = {}) => `${SUGGESTION_OPEN}\n${JSON.stringify({ ...fields, ...over })}\n${SUGGESTION_CLOSE}`;
const suggestion: PlannerSuggestion = {
  type: "exam",
  title: "Midterm",
  dueDate: "2026-10-16",
  dueTime: "09:00",
  source: 1,
  course: "Home / Biology",
};

describe("splitSuggestions", () => {
  it("takes the block out of the answer", () => {
    expect(splitSuggestions(`The midterm is on Friday [1].\n\n${block()}`)).toEqual({
      text: "The midterm is on Friday [1].",
      suggestions: [suggestion],
    });
  });

  it("leaves an answer without one as it is", () => {
    const answer = "Use `a << b` when a < b.\n\n```\ncat <<EOF\n```";
    expect(splitSuggestions(answer)).toEqual({ text: answer, suggestions: [] });
  });

  it.each([
    ["plain", `Here it is.\n\n${block()}`],
    ["fenced", `Here it is.\n\n\`\`\`json\n${block()}\n\`\`\``],
  ])("shows none of a %s block at any point of the stream", (_, answer) => {
    for (let end = 1; end <= answer.length; end++) {
      const { text, suggestions } = splitSuggestions(answer.slice(0, end));
      // A fence or a first "<" can't be told apart from the answer's own yet.
      expect(text.replace(/\n+(`{1,3}[a-z]*(\n<)?|<)$/, ""), `cut at ${end}`).toBe("Here it is.".slice(0, end).trimEnd());
      if (!answer.slice(0, end).includes(SUGGESTION_CLOSE)) expect(suggestions).toEqual([]);
    }
    expect(splitSuggestions(answer)).toEqual({ text: "Here it is.", suggestions: [suggestion] });
  });

  it("reads several, with text between and after them", () => {
    const { text, suggestions } = splitSuggestions(`Two things.\n${block()}\nAnd:\n${block({ type: "quiz", title: "Quiz 2" })}\nGood luck.`);
    expect(text).toBe("Two things.\n\nAnd:\n\nGood luck.");
    expect(suggestions.map((s) => s.title)).toEqual(["Midterm", "Quiz 2"]);
  });

  it("offers one item once, and no more than it can show", () => {
    expect(splitSuggestions(block() + block()).suggestions).toHaveLength(1);
    const many = Array.from({ length: MAX_SUGGESTIONS + 2 }, (_, i) => block({ title: `Quiz ${i}` })).join("\n");
    expect(splitSuggestions(many).suggestions).toHaveLength(MAX_SUGGESTIONS);
    expect(splitSuggestions(many).text).toBe("");
  });

  it.each([
    ["isn't JSON", `${SUGGESTION_OPEN}\n{"type": "exam",\n${SUGGESTION_CLOSE}`],
    ["is empty", `${SUGGESTION_OPEN}${SUGGESTION_CLOSE}`],
    ["has an unknown type", block({ type: "party" })],
    ["has a blank title", block({ title: "  " })],
    ["is never closed", `${SUGGESTION_OPEN}\n${JSON.stringify(fields)}`],
  ])("ignores a block that %s, keeping the others", (_, bad) => {
    expect(splitSuggestions(`Done.\n${bad}`)).toEqual({ text: "Done.", suggestions: [] });
    expect(splitSuggestions(`Done.\n${block()}\n${bad}`).suggestions).toEqual([suggestion]);
  });

  it("drops a value it can't trust rather than the item", () => {
    const [read] = splitSuggestions(block({ date: "next Friday", time: "09:00", source: "one", course: 3 })).suggestions;
    expect(read).toEqual({ ...suggestion, dueDate: null, dueTime: null, source: null, course: null });
    expect(splitSuggestions(block({ date: "2026-02-30" })).suggestions[0].dueDate).toBeNull();
    expect(splitSuggestions(block({ time: "00:00" })).suggestions[0].dueTime).toBe("23:59");
  });

  it("keeps a title to one line of the length the database allows", () => {
    const [read] = splitSuggestions(block({ title: `Essay\n${"x".repeat(300)}` })).suggestions;
    expect(read.title).toHaveLength(200);
    expect(read.title.startsWith("Essay x")).toBe(true);
  });
});

const folder = (id: string, name: string, parent_id: string | null = null) => ({ id, name, parent_id, created_at: "", updated_at: "" });
const tree = buildFolderTree([folder("bio", "Biology"), folder("lab", "Lab", "bio"), folder("chem", "Chemistry"), folder("lab2", "Lab", "chem")]);

describe("suggestionFolder", () => {
  const context = { used: 1, shortened: 0, leftOut: 0, sources: { "1": "lecture" } };
  const folderOf = (over: Partial<PlannerSuggestion>, folder_id: string | null = "lab") =>
    suggestionFolder({ ...suggestion, ...over }, context, [{ id: "lecture", folder_id }], tree);

  it("is the folder of the lecture it came from, also when that is Home", () => {
    expect(folderOf({ course: "Home / Chemistry" })).toBe("lab");
    expect(folderOf({ course: "Home / Chemistry" }, null)).toBeNull();
  });

  it.each([
    ["Home / Chemistry / Lab", "lab2"],
    ["Biology", "bio"],
    // Two folders go by it.
    ["Lab", null],
    ["Physics", null],
    [null, null],
  ])("without a lecture, goes by the course %s", (course, expected) => {
    expect(folderOf({ source: null, course })).toBe(expected);
    // A number that stands for no lecture the user has counts as none.
    expect(folderOf({ source: 7, course })).toBe(expected);
  });
});

describe("matchSuggestions", () => {
  const item = (over: Partial<PlannerItem> = {}): PlannerItem => ({
    id: "item",
    type: "exam",
    title: "Midterm",
    dueDate: "2026-10-16",
    dueTime: null,
    dateWords: null,
    notes: null,
    suggested: false,
    doneAt: null,
    folderId: "bio",
    recordingId: null,
    source: null,
    quote: null,
    proposal: null,
    ...over,
  });
  const wanted = (over: object = {}) => ({ type: "exam" as const, title: "Midterm", dueDate: "2026-10-16", folderId: "bio", ...over });
  const ids = (suggestions: ReturnType<typeof wanted>[], items: PlannerItem[]) =>
    matchSuggestions(suggestions, items).map((match) => match?.itemId ?? null);

  it("knows an item of the same course, type and date, whatever it is called", () => {
    expect(matchSuggestions([wanted({ title: "Mid-semester test" })], [item()])).toEqual([{ itemId: "item", title: "Midterm" }]);
  });

  it.each([
    ["another course", { folderId: "chem" }],
    ["another type", { type: "quiz" }],
    ["another date", { dueDate: "2026-10-23" }],
    ["no date", { dueDate: null }],
  ])("offers one of %s", (_, over) => {
    expect(ids([wanted(over)], [item()])).toEqual([null]);
  });

  it("knows an undated item, and one in Home, only by its name", () => {
    expect(ids([wanted({ dueDate: null })], [item({ dueDate: null })])).toEqual(["item"]);
    expect(ids([wanted({ dueDate: null, title: "Final" })], [item({ dueDate: null })])).toEqual([null]);
    expect(ids([wanted({ folderId: null })], [item({ folderId: null })])).toEqual(["item"]);
    expect(ids([wanted({ folderId: null, title: "Final" })], [item({ folderId: null })])).toEqual([null]);
  });

  it("lets one item stand for one suggestion, the one of its name first", () => {
    const reading = wanted({ type: "prep", title: "Read chapter 6" });
    const calculator = wanted({ type: "prep", title: "Bring a calculator" });
    expect(ids([reading, calculator], [item({ type: "prep", title: "Bring a calculator" })])).toEqual([null, "item"]);
  });

  it("matches each course of an answer on its own, and keeps the order asked", () => {
    const items = [item(), item({ id: "other", folderId: "chem" })];
    expect(ids([wanted({ folderId: "chem" }), wanted({ folderId: null }), wanted()], items)).toEqual(["other", null, "item"]);
  });
});
