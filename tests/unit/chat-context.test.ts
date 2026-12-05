import { describe, expect, it } from "vitest";
import {
  assembleChatContext,
  CHAT_BUDGET,
  CHAT_CATALOG_BUDGET,
  CHAT_MIN_SHARE,
  chatHistory,
  CUT_MARKER,
  planChatContext,
  SUMMARY_NOTE,
  weightedLength,
  type ChatContextPlan,
  type ChatSources,
  type ChatTexts,
} from "@/lib/chat-context";
import { chatAnswerContextSchema } from "@/lib/validation";

type Recording = ChatSources["recordings"][number];

const id = (n: number) => `a1000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** Recording `n`; a higher number is older. */
function recording(n: number, fields: Partial<Recording> = {}): Recording {
  return {
    id: id(n),
    title: `Lecture ${n}`,
    path: [],
    created_at: new Date(Date.UTC(2026, 9, 1) - n * 86_400_000).toISOString(),
    duration: 3_125,
    language: "en",
    chars: 1_000,
    summary_chars: 0,
    ...fields,
  };
}

/** Newest first, as get_chat_sources() lists them. */
const sources = (recordings: Recording[], total = recordings.length): ChatSources => ({ total, recordings });
const many = (count: number, fields: Partial<Recording>) => Array.from({ length: count }, (_, i) => recording(i + 1, fields));

const requestFor = (plan: ChatContextPlan, n: number) => plan.included.find((i) => i.recording.id === id(n))?.request;

/** How many weighted characters of transcript and summary the plan asks for. */
function plannedSize(plan: ChatContextPlan) {
  return plan.included.reduce((sum, { recording: r, request }) => {
    const weight = r.language === "ja" ? 4 : 1;
    return sum + weight * ("summary" in request ? r.summary_chars : Math.min(r.chars, request.head + request.tail));
  }, 0);
}

describe("weightedLength", () => {
  it("counts Japanese four times", () => {
    expect(weightedLength("abc")).toBe(3);
    expect(weightedLength("日本の講義")).toBe(20);
    expect(weightedLength("カタカナ。ＡＢ")).toBe(28);
    expect(weightedLength("a語")).toBe(5);
  });
});

describe("planChatContext", () => {
  it("sends everything whole when it fits, oldest first", () => {
    const plan = planChatContext(sources([recording(1, { chars: 50_000 }), recording(2, { chars: 100_000 })]));
    expect(plan.included.map((i) => i.recording.id)).toEqual([id(2), id(1)]);
    for (const { recording: r, request } of plan.included) {
      expect("summary" in request).toBe(false);
      if (!("summary" in request)) expect(request.head + request.tail).toBeGreaterThanOrEqual(r.chars);
    }
    expect(plan.leftOut).toBe(0);
  });

  it("shortens one huge recording to the budget, keeping its start and end", () => {
    const plan = planChatContext(sources([recording(1, { chars: 2_000_000 })]));
    const request = requestFor(plan, 1);
    expect(request).toMatchObject({ id: id(1) });
    if (!request || "summary" in request) throw new Error("expected a transcript");
    expect(request.head + request.tail).toBe(CHAT_BUDGET - weightedLength(plan.catalog));
    expect(Math.abs(request.head - request.tail)).toBeLessThanOrEqual(1);
  });

  it("keeps short transcripts whole and splits the rest evenly", () => {
    const plan = planChatContext(sources([recording(1, { chars: 900_000 }), recording(2, { chars: 1_000 }), recording(3, { chars: 700_000 })]));
    const chars = (n: number) => {
      const r = requestFor(plan, n);
      if (!r || "summary" in r) throw new Error("expected a transcript");
      return r.head + r.tail;
    };
    expect(chars(2)).toBeGreaterThanOrEqual(1_000);
    expect(Math.abs(chars(1) - chars(3))).toBeLessThanOrEqual(1);
    expect(plannedSize(plan)).toBeLessThanOrEqual(CHAT_BUDGET - weightedLength(plan.catalog));
    expect(plannedSize(plan)).toBeGreaterThan(CHAT_BUDGET - weightedLength(plan.catalog) - 10);
  });

  it("asks for a quarter as much Japanese", () => {
    const plan = planChatContext(sources([recording(1, { chars: 500_000, language: "ja" })]));
    const r = requestFor(plan, 1);
    if (!r || "summary" in r) throw new Error("expected a transcript");
    expect(r.head + r.tail).toBe(Math.floor((CHAT_BUDGET - weightedLength(plan.catalog)) / 4));
  });

  it("lets the oldest of hundreds give way to summaries or their catalog line", () => {
    const recordings = many(400, { chars: 30_000, summary_chars: 1_500 });
    recordings[399] = recording(400, { chars: 30_000 }); // the oldest has no summary
    const plan = planChatContext(sources(recordings));

    expect(plannedSize(plan)).toBeLessThanOrEqual(CHAT_BUDGET - weightedLength(plan.catalog));
    const kinds = recordings.map((_, i) => {
      const r = requestFor(plan, i + 1);
      return !r ? "none" : "summary" in r ? "summary" : "transcript";
    });
    // Newest first: transcripts, then summaries, then nothing.
    expect(kinds.join(",")).toMatch(/^(transcript,)+(summary,)+(none,)*none$/);
    for (const { request } of plan.included) {
      if (!("summary" in request)) expect(request.head + request.tail).toBeGreaterThanOrEqual(CHAT_MIN_SHARE);
    }
    expect(plan.leftOut).toBe(kinds.filter((k) => k === "none").length);
    expect(plan.catalog).toContain("Lecture 400 |");
  });

  it("gives the whole budget to transcripts when nothing has a summary", () => {
    const plan = planChatContext(sources(many(400, { chars: 30_000 })));
    expect(plan.included.length).toBe(Math.floor((CHAT_BUDGET - weightedLength(plan.catalog)) / CHAT_MIN_SHARE));
    expect(plan.included.at(-1)?.recording.id).toBe(id(1));
    expect(plan.leftOut).toBe(400 - plan.included.length);
  });

  it("counts recordings beyond the listed ones as left out", () => {
    const plan = planChatContext(sources(many(2, {}), 620));
    expect(plan.leftOut).toBe(618);
    expect(plan.catalog).toContain("Lectures covered: 620. Only the newest 2 are listed.");
  });

  it("lists every lecture by name, folder, date and length, oldest first", () => {
    const plan = planChatContext(sources([recording(0, { path: ["Biology", "Week 1"] }), recording(1, { chars: 0 })]));
    expect(plan.catalog).toBe(
      "Lectures covered: 2.\n- Lecture 1 | Home | 2026-09-30 | 52:05\n- Lecture 0 | Home / Biology / Week 1 | 2026-10-01 | 52:05",
    );
    // A recording without text is only listed, and doesn't count as left out.
    expect(plan.included).toHaveLength(1);
    expect(plan.leftOut).toBe(0);
  });

  it("keeps a catalog of long Japanese names within its share, dropping the oldest", () => {
    const plan = planChatContext(sources(many(500, { title: "講".repeat(200), path: Array(10).fill("義".repeat(100)) })));
    expect(weightedLength(plan.catalog)).toBeLessThanOrEqual(CHAT_CATALOG_BUDGET + 100);
    expect(plan.catalog).toMatch(/Only the newest \d+ are listed/);
    expect(plannedSize(plan)).toBeLessThanOrEqual(CHAT_BUDGET - weightedLength(plan.catalog));
  });

  it("copes with an empty library", () => {
    expect(planChatContext(sources([]))).toEqual({ catalog: "There are no lectures yet.", included: [], leftOut: 0 });
  });

  it("gives the same plan every time", () => {
    const input = sources(many(300, { chars: 5_000, summary_chars: 500 }));
    expect(planChatContext(input)).toEqual(planChatContext(structuredClone(input)));
  });
});

describe("assembleChatContext", () => {
  const plan = planChatContext(
    sources([recording(1, { path: ["Biology"] }), recording(2, { chars: 900_000 }), recording(3), recording(4)]),
  );
  const texts: ChatTexts = [
    { id: id(1), head: "newest", tail: "", cut: false },
    { id: id(2), head: "start", tail: "end", cut: true },
    { id: id(3), head: "  ", tail: "", cut: false }, // nothing left after the filter
    // 4 was deleted after it was listed
  ];

  it("numbers the lectures that have text, oldest first, and reports them", () => {
    const { sources: sent, context, catalog } = assembleChatContext(plan, texts);
    expect(sent).toEqual([
      { ref: 1, title: "Lecture 2", folder: "Home", date: "2026-09-29", text: `start\n\n${CUT_MARKER}\n\nend` },
      { ref: 2, title: "Lecture 1", folder: "Home / Biology", date: "2026-09-30", text: "newest" },
    ]);
    expect(context).toEqual({ used: 2, shortened: 1, leftOut: 0, sources: { 1: id(2), 2: id(1) } });
    expect(chatAnswerContextSchema.parse(context)).toEqual(context);
    expect(catalog).toBe(plan.catalog);
  });

  it("marks a summary as one and counts it as shortened", () => {
    const summarized = assembleChatContext(
      { catalog: "c", leftOut: 3, included: [{ recording: recording(1), request: { id: id(1), summary: true } }] },
      [{ id: id(1), head: "the gist", tail: "", cut: false }],
    );
    expect(summarized.sources[0].text).toBe(`${SUMMARY_NOTE}\nthe gist`);
    expect(summarized.context).toMatchObject({ used: 1, shortened: 1, leftOut: 3 });
  });
});

describe("chatHistory", () => {
  const user = (content: string) => ({ role: "user", content });
  const assistant = (content: string) => ({ role: "assistant", content });

  it("keeps answered questions with their answers", () => {
    expect(chatHistory([user("a"), assistant("A"), user("unanswered"), user("b"), assistant("B"), user("failed")])).toEqual([
      { role: "user", message: "a" },
      { role: "assistant", message: "A" },
      { role: "user", message: "b" },
      { role: "assistant", message: "B" },
    ]);
  });

  it("keeps the last 10 messages, starting with a question", () => {
    const messages = Array.from({ length: 8 }, (_, i) => [user(`q${i}`), assistant(`a${i}`)]).flat();
    // A window that cut a pair in half would start with an answer.
    const history = chatHistory(messages.slice(1));
    expect(history).toHaveLength(10);
    expect(history[0]).toEqual({ role: "user", message: "q3" });
  });
});
