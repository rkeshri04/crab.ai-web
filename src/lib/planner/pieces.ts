import { weightedLength } from "@/lib/chat/chat-context";

/**
 * Cuts a long transcript into pieces the model reads one at a time, so the
 * middle is never skipped. Sizes are weighted characters (lib/chat-context),
 * which keeps a Japanese piece the same number of tokens as an English one.
 */

/** About 15,000 tokens: a one-hour English lecture is one piece. */
export const SCAN_PIECE_SIZE = 60_000;
/** Pieces share this much, so something said across a cut is whole in one of them. */
export const SCAN_OVERLAP = 2_000;

/** Where a cut reads best, best first. */
const BOUNDARIES = [/\n/, /[.!?。！？]/, /[\s、,]/];

/** The index after the last good place to cut in `chars[from..to)`, or `to`. */
function cutBefore(chars: string[], from: number, to: number): number {
  for (const boundary of BOUNDARIES) {
    for (let i = to - 1; i >= from; i--) {
      if (boundary.test(chars[i])) return i + 1;
    }
  }
  return to;
}

export function splitForScan(text: string, size = SCAN_PIECE_SIZE, overlap = SCAN_OVERLAP): string[] {
  if (weightedLength(text) <= size) return [text];

  // Code points, so a cut can't halve a character.
  const chars = Array.from(text);
  const weights = chars.map(weightedLength);
  const pieces: string[] = [];
  let start = 0;
  for (;;) {
    let end = start;
    for (let weight = 0; end < chars.length && weight + weights[end] <= size; end++) weight += weights[end];
    if (end === chars.length) return [...pieces, chars.slice(start).join("")];

    // Only the last fifth is searched, so pieces don't come out much shorter than asked.
    const cut = cutBefore(chars, end - Math.floor((end - start) / 5), end);
    pieces.push(chars.slice(start, cut).join(""));

    let next = cut;
    for (let weight = 0; next > start + 1 && weight + weights[next - 1] <= overlap; next--) weight += weights[next - 1];
    // Start the next piece on a whole word where the overlap has one.
    const word = chars.slice(next, cut).findIndex((c) => /[\s、。,.]/.test(c));
    start = word === -1 ? next : next + word + 1;
  }
}
