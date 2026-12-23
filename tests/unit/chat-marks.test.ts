import { describe, expect, it, vi } from "vitest";
import { CHAT_MARKS_BUDGET, CUT_MARKER, SUMMARY_NOTE, weightedLength, type ChatSource } from "@/lib/chat/chat-context";
import { chatMarksText, MARKS_UNREAD, recordingMarksText } from "@/lib/chat/chat-marks";

vi.mock("server-only", () => ({}));
const { loadMarksByRecording } = await import("@/server/chunks");

const TIMED = "[0:00] Cells divide. [0:31] They grow. [75:10] They die.";
/** Paragraphs a minute apart. */
const lecture = (minutes: number) => Array.from({ length: minutes }, (_, i) => `[${i}:00] words`).join(" ");
const everyMinute = (minutes: number) => Array.from({ length: minutes }, (_, i) => i * 60 + 5);

describe("recordingMarksText", () => {
  it("gives the time of the paragraph that holds each mark, once each", () => {
    expect(recordingMarksText(TIMED, [30, 31, 50, 4_511])).toBe("4 marks, in the paragraphs at [0:00], [0:31], [75:10]");
    expect(recordingMarksText(TIMED, [40])).toBe("1 mark, in the paragraphs at [0:31]");
  });

  it("gives a mark before the first words to the first paragraph", () => {
    expect(recordingMarksText("[0:20] Hello.", [3])).toBe("1 mark, in the paragraphs at [0:20]");
  });

  it("passes over a time the word filter broke", () => {
    expect(recordingMarksText("[0:00] a [:00] b [2:00] c", [70, 130])).toBe("2 marks, in the paragraphs at [0:00], [2:00]");
  });

  it("says when there are none, and when they couldn't be read", () => {
    expect(recordingMarksText(TIMED, [])).toBe("No moments are marked in this recording.");
    expect(recordingMarksText(TIMED, null)).toBe(MARKS_UNREAD);
  });

  it("gives the marks' own times, not to be cited, when the text has none", () => {
    expect(recordingMarksText("Cells divide.", [5, 754])).toBe(
      "2 marks, at 0:05, 12:34. The text has no times, so which part of it was marked isn't known.",
    );
  });

  it("stays within the budget however many there are, and says that some are missing", () => {
    const text = recordingMarksText(lecture(1_440), everyMinute(1_440));
    expect(text).toMatch(/^1440 marks, .*\[499:00\] and later ones that aren't listed$/);
    expect(weightedLength(text)).toBeLessThanOrEqual(CHAT_MARKS_BUDGET);
  });
});

describe("chatMarksText", () => {
  const source = (ref: number, text = TIMED): ChatSource => ({ ref, title: `Lecture ${ref}`, folder: "Home", date: "2026-10-01", text });
  const text = (sources: ChatSource[], marks: Record<string, number[]> | null, leftOut = 0) =>
    chatMarksText({
      sources,
      recordingIds: Object.fromEntries(sources.map((s) => [s.ref, `r${s.ref}`])),
      marks: marks && new Map(Object.entries(marks)),
      leftOut,
    });

  it("has a line for each source with marks, in the form an answer cites", () => {
    expect(text([source(1), source(2), source(3)], { r1: [40], r3: [0, 4_600] })).toBe(
      "Sources with marked moments: 2.\n- Source 1: 1 mark, in the paragraphs at [1 @ 0:31]\n- Source 3: 2 marks, in the paragraphs at [3 @ 0:00], [3 @ 75:10]",
    );
  });

  it("says when there are none, and when they couldn't be read", () => {
    expect(text([source(1)], {})).toBe("No moments are marked in the sources given with their text.");
    expect(text([source(1)], null)).toBe(MARKS_UNREAD);
  });

  it("doesn't pass off lectures sent without their text as unmarked", () => {
    const unknown = /may have marks that aren't listed here/;
    expect(text([source(1), source(2, `${SUMMARY_NOTE}\nCells.`)], { r2: [40] })).toMatch(unknown);
    expect(text([source(1)], {}, 3)).toMatch(unknown);
    expect(text([source(1)], {})).not.toMatch(unknown);
  });

  it("never gives a mark in the part that is left out to a paragraph beside it", () => {
    const cut = `[0:00] a [1:00] b\n\n${CUT_MARKER}\n\nc [9:00] d`;
    expect(text([source(1, cut)], { r1: [70, 89, 90, 539, 541] })).toContain(
      "- Source 1: 5 marks, in the paragraphs at [1 @ 1:00], [1 @ 9:00], 2 in or near the part that is left out",
    );
    expect(text([source(1, cut)], { r1: [300] })).toContain("- Source 1: 1 mark, 1 in or near the part that is left out");
  });

  it("drops the oldest lectures' marks when they don't fit, and says so", () => {
    const sources = Array.from({ length: 10 }, (_, i) => source(i + 1, lecture(200)));
    const marks = Object.fromEntries(sources.map((s) => [`r${s.ref}`, everyMinute(200)]));
    const result = text(sources, marks);
    expect(weightedLength(result)).toBeLessThanOrEqual(CHAT_MARKS_BUDGET);
    const listed = [...result.matchAll(/^- Source (\d+):/gm)].map(([, ref]) => Number(ref));
    expect(listed.at(-1)).toBe(10);
    expect(listed).toEqual([...listed].sort((a, b) => a - b));
    expect(listed.length).toBeLessThan(10);
    expect(result).toContain(`Sources with marked moments: 10. Only the newest ${listed.length} are listed.`);
  });

  it("always has room for the newest lecture's marks", () => {
    expect(text([source(500, lecture(1_440))], { r500: everyMinute(1_440) })).toContain("- Source 500: 1440 marks");
  });
});

describe("loadMarksByRecording", () => {
  /** A client whose queries answer with the marks of the ids they ask for, a page at a time. */
  function client(rows: { recording_id: string; at_seconds: number }[], failing?: string) {
    const asked: string[][] = [];
    const from = () => {
      let ids: string[] = [];
      const builder = {
        select: () => builder,
        order: () => builder,
        in: (_: string, wanted: string[]) => (asked.push((ids = wanted)), builder),
        range: async (start: number, end: number) => {
          const found = rows.filter((row) => ids.includes(row.recording_id));
          if (failing && ids.includes(failing)) return { data: null, error: { code: "57014" }, count: null };
          return { data: found.slice(start, end + 1), error: null, count: found.length };
        },
      };
      return builder;
    };
    return { supabase: { from } as never, asked };
  }
  const ids = Array.from({ length: 250 }, (_, i) => `r${i}`);

  it("reads every page and every recording, some at a time", async () => {
    const many = Array.from({ length: 1_500 }, (_, i) => ({ recording_id: "r0", at_seconds: i }));
    const { supabase, asked } = client([...many, { recording_id: "r249", at_seconds: 7 }]);
    const { data } = await loadMarksByRecording(supabase, ids);
    expect(data!.get("r0")).toEqual(many.map((row) => row.at_seconds));
    expect(data!.get("r249")).toEqual([7]);
    expect(data!.size).toBe(2);
    expect(Math.max(...asked.map((batch) => batch.length))).toBe(100);
  });

  it("asks nothing for no recordings, and passes on a failure of any part", async () => {
    const { supabase, asked } = client([], "r200");
    expect(await loadMarksByRecording(supabase, [])).toEqual({ data: new Map(), error: null });
    expect(asked).toEqual([]);
    expect(await loadMarksByRecording(supabase, ids)).toEqual({ data: null, error: { code: "57014" } });
  });
});
