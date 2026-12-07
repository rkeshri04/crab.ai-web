/**
 * Checks that words the model says it copied are really in the transcript,
 * which removes most invented items.
 */

/** A shorter quote could be found in almost any lecture, so it shows nothing. */
export const MIN_QUOTE_CHARS = 6;

/**
 * Letters and digits only. Speech recognition spaces and punctuates unevenly
 * (Japanese especially), and the model tidies both when it copies.
 */
export const normalizeForMatch = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]/gu, "");

/** Whether either text holds the other. */
export function overlaps(a: string, b: string): boolean {
  const [x, y] = [normalizeForMatch(a), normalizeForMatch(b)];
  return x !== "" && y !== "" && (x.includes(y) || y.includes(x));
}

/** Looks words up in `transcript`, which is normalized once for all of them. */
export function quoteFinder(transcript: string): (words: string, minChars?: number) => boolean {
  const haystack = normalizeForMatch(transcript);
  return (words, minChars = 1) => {
    const needle = normalizeForMatch(words);
    return needle.length >= minChars && haystack.includes(needle);
  };
}
