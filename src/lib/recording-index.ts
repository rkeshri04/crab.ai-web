import { weightedLength } from "./chat-context";
import { cutPassages, type Passage } from "./chat-routing";

/**
 * What a recording's index is made of, as pure steps so they can be tested
 * without a model or a database (the job that runs them is
 * server/recording-index.ts). The index is the card's vector and one vector per
 * passage of the transcript; see docs/plans/lecture-routing-implementation.md.
 */

/** The size of every vector: bge-m3's, and the database's `halfvec(1024)`. */
export const EMBED_DIMENSIONS = 1_024;

/** What the worker takes in one embed call. */
export const MAX_EMBED_TEXTS = 100;
/**
 * The model refuses a call of over 60,000 tokens. Weighted characters stand for
 * tokens well enough (Japanese is about a token a character, English a quarter
 * of one), and half the limit leaves room for a bad guess.
 */
export const MAX_EMBED_WEIGHT = 100_000;

/** What save_recording_index() takes; a longer lecture is indexed by its start. */
export const MAX_INDEXED_PASSAGES = 3_000;

/** The transcript's passages, as many as can be stored. */
export function indexPassages(transcript: string): Passage[] {
  return cutPassages(transcript).slice(0, MAX_INDEXED_PASSAGES);
}

/** Splits texts into embed calls the worker accepts, keeping their order. */
export function embedBatches(texts: readonly string[]): string[][] {
  const batches: string[][] = [];
  let weight = 0;
  for (const text of texts) {
    const size = weightedLength(text);
    const last = batches.at(-1);
    if (!last || last.length >= MAX_EMBED_TEXTS || weight + size > MAX_EMBED_WEIGHT) {
      batches.push([text]);
      weight = 0;
    } else last.push(text);
    weight += size;
  }
  return batches;
}

/**
 * Five significant digits are far more than a 16-bit `halfvec` keeps, and make
 * a lecture's passages about half the size to send.
 */
const shorten = (vector: readonly number[]) => vector.map((x) => Number(x.toPrecision(5)));

/** A vector as the database reads a `halfvec` given as text. */
export const vectorLiteral = (vector: readonly number[]) => `[${shorten(vector).join(",")}]`;

/** The passages with their vectors, as save_recording_index() takes them. Throws when they don't match. */
export function passageRows(passages: readonly Passage[], vectors: readonly (readonly number[])[]) {
  if (passages.length !== vectors.length) throw new Error("Every passage needs exactly one vector.");
  return passages.map(({ seq, start }, i) => ({ seq, start, embedding: shorten(vectors[i]) }));
}
