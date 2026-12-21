import { describe, expect, it } from "vitest";
import { weightedLength } from "@/lib/chat/chat-context";
import { splitForScan } from "@/lib/planner/pieces";
import { overlaps, quoteFinder } from "@/lib/planner/quote";

describe("quoteFinder", () => {
  const said = quoteFinder("Okay so the midterm is\n\non Friday, bring a calculator. 来週 の 金曜日 に 小テスト");

  it("ignores case, spacing, punctuation and character width", () => {
    expect(said("The midterm is on Friday.")).toBe(true);
    expect(said("来週の金曜日に小テスト")).toBe(true);
    expect(quoteFinder("ページ１０")("ページ10")).toBe(true);
  });

  it("refuses words that weren't said", () => {
    expect(said("the final is on Friday")).toBe(false);
    expect(said("…")).toBe(false);
  });

  it("can ask for a minimum length", () => {
    expect(said("so", 6)).toBe(false);
  });

  it("tells whether one text holds another", () => {
    expect(overlaps("the midterm is on Friday", "Midterm is on Friday!")).toBe(true);
    expect(overlaps("", "anything")).toBe(false);
  });
});

describe("splitForScan", () => {
  const rebuild = (text: string, pieces: string[]) => {
    // Every piece is part of the text, starts no later than the last one ended, and nothing is left over.
    let covered = 0;
    let from = 0;
    for (const piece of pieces) {
      const at = text.indexOf(piece, from);
      expect(at).toBeGreaterThanOrEqual(0);
      expect(at).toBeLessThanOrEqual(covered);
      covered = at + piece.length;
      from = at + 1;
    }
    expect(covered).toBe(text.length);
  };

  it("leaves a short transcript whole", () => {
    expect(splitForScan("short", 100, 10)).toEqual(["short"]);
  });

  it("cuts a long one at sentence ends, overlapping", () => {
    const text = Array.from({ length: 200 }, (_, i) => `Sentence number ${i} ends here.`).join(" ");
    const pieces = splitForScan(text, 600, 100);
    expect(pieces.length).toBeGreaterThan(5);
    for (const piece of pieces) expect(piece.length).toBeLessThanOrEqual(600);
    expect(pieces[0].endsWith(".")).toBe(true);
    expect(pieces[1].length + pieces[0].length).toBeGreaterThan(600);
    rebuild(text, pieces);
  });

  it("gives Japanese pieces a quarter of the characters, with no spaces to cut at", () => {
    const text = Array.from({ length: 300 }, (_, i) => `これは${i}番目の文です。`).join("");
    const pieces = splitForScan(text, 800, 80);
    for (const piece of pieces) expect(weightedLength(piece)).toBeLessThanOrEqual(800);
    expect(pieces[0].endsWith("。")).toBe(true);
    rebuild(text, pieces);
  });

  it("still moves forward through text with nowhere to cut", () => {
    const pieces = splitForScan("😀".repeat(500), 100, 150);
    expect(pieces.at(-1)!.endsWith("😀")).toBe(true);
    expect(pieces.every((p) => p.isWellFormed())).toBe(true);
  });
});
