import { describe, expect, it } from "vitest";
import { CHAT_BUDGET, weightedLength, type ChatRecording } from "@/lib/chat/chat-context";
import {
  blendQueries,
  cosineDistance,
  cutPassages,
  PASSAGE_OVERLAP,
  PASSAGE_SIZE,
  rankSources,
  routingOrder,
  usedRecordings,
} from "@/lib/chat/chat-routing";

const recording = (id: string, chars = 1_000, language = "en"): ChatRecording => ({
  id,
  title: id,
  path: [],
  created_at: "2026-10-01T00:00:00.000Z",
  duration: 3_000,
  language,
  chars,
  summary_chars: 0,
});

describe("rankSources", () => {
  it("orders recordings by their nearest passage, nearest first", () => {
    expect(rankSources([{ id: "far", passage: 0.9 }, { id: "near", passage: 0.1 }, { id: "middle", passage: 0.4 }])).toEqual(["near", "middle", "far"]);
  });

  it("breaks ties by id, so the order is the same every time", () => {
    expect(rankSources([{ id: "b", passage: 0.3 }, { id: "a", passage: 0.3 }, { id: "c", passage: 0.1 }])).toEqual(["c", "a", "b"]);
    expect(rankSources([{ id: "a", passage: 0.3 }, { id: "b", passage: 0.3 }])).toEqual(["a", "b"]);
  });

  it("ignores distances that aren't numbers", () => {
    expect(rankSources([{ id: "broken", passage: Number.NaN }, { id: "infinite", passage: Infinity }, { id: "ok", passage: 0.5 }])).toEqual(["ok"]);
  });

  it("takes a recording's nearest distance when it is listed twice", () => {
    expect(rankSources([{ id: "a", passage: 0.9 }, { id: "b", passage: 0.5 }, { id: "a", passage: 0.1 }])).toEqual(["a", "b"]);
  });

  it("ranks nothing when nothing has a distance", () => {
    expect(rankSources([])).toEqual([]);
  });
});

describe("routingOrder", () => {
  // Newest first, as get_chat_sources() lists them.
  const recordings = ["r1", "r2", "r3", "r4", "r5"].map((id) => recording(id));

  it("puts the ranked first and then those with no index, newest first", () => {
    expect(routingOrder({ recordings, ranked: ["r4", "r2"] })).toEqual(["r4", "r2", "r1", "r3", "r5"]);
  });

  it("names every recording once and ignores ids it doesn't know", () => {
    const order = routingOrder({ recordings, ranked: ["r3", "r3", "foreign"], previous: ["gone", "r5", "r5"] });
    expect(order).toEqual(["r5", "r3", "r1", "r2", "r4"]);
  });

  it("puts the lectures of the previous answer first, in the new ranking's order", () => {
    const order = routingOrder({ recordings, ranked: ["r4", "r2", "r5"], previous: ["r5", "r1", "r2"] });
    expect(order).toEqual(["r2", "r5", "r1", "r4", "r3"]);
  });

  it("keeps previous lectures only up to half the budget", () => {
    const big = [recording("r1", 150_000), recording("r2", 150_000), recording("r3", 40_000), recording("r4")];
    // Half of 400,000 is 200,000: r1 fits, r2 doesn't, r3 does.
    expect(routingOrder({ recordings: big, ranked: ["r4"], previous: ["r1", "r2", "r3"] })).toEqual(["r1", "r3", "r4", "r2"]);
    expect(routingOrder({ recordings: big, ranked: ["r4"], previous: ["r1", "r2", "r3"], total: CHAT_BUDGET / 4 })).toEqual(["r3", "r4", "r1", "r2"]);
  });

  it("counts Japanese lectures four times against that half", () => {
    const list = [recording("r1", 60_000, "ja"), recording("r2")];
    expect(routingOrder({ recordings: list, ranked: ["r2"], previous: ["r1"], total: 400_000 })).toEqual(["r2", "r1"]);
  });
});

describe("usedRecordings", () => {
  it("lists a previous answer's recordings in the order it numbered them", () => {
    expect(usedRecordings({ sources: { "10": "j", "2": "b", "1": "a" } })).toEqual(["a", "b", "j"]);
    expect(usedRecordings(null)).toEqual([]);
  });
});

describe("vectors", () => {
  it("measures cosine distance like pgvector's <=>", () => {
    expect(cosineDistance([1, 0], [2, 0])).toBeCloseTo(0);
    expect(cosineDistance([1, 0], [0, 3])).toBeCloseTo(1);
    expect(cosineDistance([1, 0], [-1, 0])).toBeCloseTo(2);
    expect(cosineDistance([0, 0], [1, 0])).toBe(1);
    expect(() => cosineDistance([1], [1, 2])).toThrow();
  });

  it("reads a question with the one before it, which counts half as much", () => {
    expect(blendQueries([1, 0])).toEqual([1, 0]);
    const [x, y] = blendQueries([1, 0], [0, 5]);
    expect(Math.hypot(x, y)).toBeCloseTo(1);
    expect(y / x).toBeCloseTo(0.5);
    expect(cosineDistance(blendQueries([1, 0], [0, 5]), [1, 0])).toBeLessThan(cosineDistance(blendQueries([1, 0], [0, 5]), [0, 1]));
  });

  it("falls back to the question when the two cancel out", () => {
    expect(blendQueries([1, 0], [-2, 0])).toEqual([1, 0]);
    expect(() => blendQueries([1, 0], [1])).toThrow();
  });
});

describe("cutPassages", () => {
  const words = (count: number) => Array.from({ length: count }, (_, i) => `word${i}`).join(" ");

  it("keeps a short transcript as one passage and a blank one as none", () => {
    expect(cutPassages("a short lecture")).toEqual([{ seq: 0, start: 0, text: "a short lecture" }]);
    expect(cutPassages("  \n ")).toEqual([]);
    expect(cutPassages("")).toEqual([]);
  });

  it("cuts English into overlapping passages that cover the whole transcript", () => {
    const text = words(2_000);
    const passages = cutPassages(text);
    expect(passages.length).toBeGreaterThan(5);
    passages.forEach((p, i) => {
      expect(p.seq).toBe(i);
      expect(weightedLength(p.text)).toBeLessThanOrEqual(PASSAGE_SIZE);
      expect(text.slice(p.start, p.start + p.text.length)).toBe(p.text);
      // Passages begin and end at words.
      if (i > 0) expect(text[p.start - 1]).toBe(" ");
      if (i < passages.length - 1) expect(p.text.endsWith(" ")).toBe(true);
    });
    // Each repeats the end of the one before it, and together they reach the last word.
    passages.slice(1).forEach((p, i) => {
      const before = passages[i];
      expect(p.start).toBeGreaterThan(before.start);
      expect(p.start).toBeLessThan(before.start + before.text.length);
      expect(before.start + before.text.length - p.start).toBeLessThanOrEqual(PASSAGE_OVERLAP);
    });
    expect(passages.at(-1)!.text.trimEnd().endsWith("word1999")).toBe(true);
  });

  it("weighs Japanese four times, so a passage holds a quarter of the characters", () => {
    const text = "これは講義の一部です。".repeat(400);
    const passages = cutPassages(text);
    for (const p of passages) expect(weightedLength(p.text)).toBeLessThanOrEqual(PASSAGE_SIZE);
    for (const p of passages.slice(0, -1)) expect(Array.from(p.text).length).toBeGreaterThan(PASSAGE_SIZE / 4 - 50);
    // With no spaces, a passage is cut where its size ends, and still covers everything.
    expect(passages.at(-1)!.start + Array.from(passages.at(-1)!.text).length).toBe(Array.from(text).length);
    expect(passages.map((p) => p.start)).toEqual([...passages.map((p) => p.start)].sort((a, b) => a - b));
  });

  it("counts positions in characters, not UTF-16 units", () => {
    const text = `${"😀".repeat(10)} ${words(1_000)}`;
    const second = cutPassages(text)[1];
    expect(Array.from(text).slice(second.start, second.start + 5).join("")).toBe(Array.from(second.text).slice(0, 5).join(""));
  });

  it("takes the size and overlap it is given, and refuses ones that would never end", () => {
    const small = cutPassages(words(100), { size: 100, overlap: 0 });
    expect(small.every((p) => p.text.length <= 100)).toBe(true);
    expect(small.map((p) => p.text).join("").replace(/\s/g, "")).toBe(words(100).replace(/\s/g, ""));
    expect(() => cutPassages("text", { size: 100, overlap: 100 })).toThrow();
    expect(() => cutPassages("text", { size: 0 })).toThrow();
  });
});
