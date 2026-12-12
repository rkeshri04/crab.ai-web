import { CHAT_BUDGET, transcriptSize, weightedLength, type ChatRecording } from "@/lib/chat-context";
import type { ChatAnswerContext } from "@/lib/validation";

/**
 * Choosing the lectures a question across recordings sends, from how close each
 * lecture's index card and passages are to the question. Everything here is
 * pure: the vectors and distances come from elsewhere, and what comes out is an
 * order that planChatContext() fills the budget by.
 */

/** Reciprocal rank fusion's constant: it keeps one list's first place from outweighing two lists' agreement. */
export const RANK_CONSTANT = 60;
/** The part of the budget the previous answer's lectures may keep, so a follow-up keeps its cached prompt prefix. */
export const FOLLOW_UP_FRACTION = 0.5;
/**
 * How much more the passage ranking counts than the card ranking. A passage that
 * is nearest the question is the lecture's best evidence for a remark made in
 * passing, which a card can't hold. A card has nothing to say about such a
 * question, so its ranking is noise (the right lecture's card ranked 8th to 13th
 * in the evaluation) and must not outvote a passage that ranks it first. Ranks at
 * constant 60 differ so little that this takes a large weight: 4 still lost two
 * such questions, 16 didn't, and 64 or more changed nothing. At 16 the cards
 * mostly break ties and rank the lectures a question doesn't touch.
 */
export const PASSAGE_WEIGHT = 16;
/** How much the previous question counts beside the new one when the two are read together. */
export const PREVIOUS_QUESTION_WEIGHT = 0.5;

/** How close one recording is to a question: its best card and best passage, 0 for the same and 2 for opposite. */
export interface SourceDistance {
  id: string;
  /** Null when the recording has no card. */
  card: number | null;
  /** Null when the recording has no passages. */
  passage: number | null;
}

/** Ids of the recordings that have a distance, nearest first. Ties go by id, so the order is the same every time. */
function nearestFirst(distances: readonly SourceDistance[], pick: (d: SourceDistance) => number | null): string[] {
  const best = new Map<string, number>();
  for (const d of distances) {
    const distance = pick(d);
    if (distance === null || !Number.isFinite(distance)) continue;
    best.set(d.id, Math.min(best.get(d.id) ?? Infinity, distance));
  }
  return [...best].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).map(([id]) => id);
}

/** How the rankings are merged. */
export interface FusionOptions {
  /** How much each ranking counts, in the order given; 1 for one that isn't listed. */
  weights?: readonly number[];
  /** Added to a rank before it is inverted: the larger it is, the less a first place beats a second. */
  constant?: number;
}

/**
 * Merges rankings, each best first, into one. A lecture scores `weight / (60 + rank)`
 * in every list it is in, and the scores add up. Only ranks count, so the
 * lists' own scores (here, two kinds of distance) are never compared.
 */
export function fuseRankings(rankings: readonly (readonly string[])[], { weights = [], constant = RANK_CONSTANT }: FusionOptions = {}): string[] {
  const scores = new Map<string, number>();
  rankings.forEach((ranking, list) => {
    const weight = weights[list] ?? 1;
    ranking.forEach((id, i) => scores.set(id, (scores.get(id) ?? 0) + weight / (constant + i + 1)));
  });
  return [...scores].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([id]) => id);
}

/** Recordings with a card or passages, most likely to hold the answer first. Passages count `PASSAGE_WEIGHT` times as much as cards. */
export function rankSources(distances: readonly SourceDistance[], { weights = [1, PASSAGE_WEIGHT], constant }: FusionOptions = {}): string[] {
  return fuseRankings([nearestFirst(distances, (d) => d.card), nearestFirst(distances, (d) => d.passage)], { weights, constant });
}

/** The recordings the previous answer used, in the order it numbered them. */
export function usedRecordings(context: Pick<ChatAnswerContext, "sources"> | null): string[] {
  if (!context) return [];
  return Object.entries(context.sources)
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([, id]) => id);
}

/**
 * Every recording, in the order the budget is filled by. First those the
 * previous answer used, while they stay within half the budget, so a follow-up
 * such as "what about the second one?" keeps its lectures. Then the ranked
 * ones. Last those with no index, newest first. Ids that aren't in `recordings`
 * are ignored, so a stale or invented one changes nothing.
 *
 * `recordings` are newest first, as get_chat_sources() lists them.
 */
export function routingOrder({
  recordings,
  ranked,
  previous = [],
  total = CHAT_BUDGET,
}: {
  recordings: readonly ChatRecording[];
  ranked: readonly string[];
  previous?: readonly string[];
  total?: number;
}): string[] {
  const byId = new Map(recordings.map((r) => [r.id, r]));
  const known = (ids: readonly string[]) => [...new Set(ids)].filter((id) => byId.has(id));
  const rankedKnown = known(ranked);
  const place = new Map(rankedKnown.map((id, i) => [id, i]));

  // Of the previous lectures the ones this question ranks highest stay, and those it doesn't rank, newest first.
  const last = rankedKnown.length;
  const newest = new Map(recordings.map((r, i) => [r.id, i]));
  const candidates = known(previous).sort(
    (a, b) => (place.get(a) ?? last) - (place.get(b) ?? last) || newest.get(a)! - newest.get(b)!,
  );
  let room = Math.floor(total * FOLLOW_UP_FRACTION);
  const carried = candidates.filter((id) => {
    const size = transcriptSize(byId.get(id)!);
    if (size > room) return false;
    room -= size;
    return true;
  });

  return [...new Set([...carried, ...rankedKnown, ...recordings.map((r) => r.id)])];
}

/** The vector's length. */
const norm = (v: readonly number[]) => Math.sqrt(v.reduce((sum, x) => sum + x * x, 0));

function sameSize(a: readonly number[], b: readonly number[]) {
  if (a.length !== b.length) throw new Error("Vectors must have the same length.");
}

/** 0 for the same direction, 1 for unrelated, 2 for opposite: what pgvector's `<=>` returns. */
export function cosineDistance(a: readonly number[], b: readonly number[]): number {
  sameSize(a, b);
  const size = norm(a) * norm(b);
  if (size === 0) return 1;
  return 1 - a.reduce((sum, x, i) => sum + x * b[i], 0) / size;
}

/**
 * One vector for a question read together with the one before it: the new
 * question counts fully and the previous half as much. Without a previous
 * question, the new one unchanged.
 */
export function blendQueries(question: readonly number[], previous?: readonly number[]): number[] {
  if (!previous) return [...question];
  sameSize(question, previous);
  // Each is scaled to length 1 first, so a longer question doesn't outweigh a short one.
  const q = norm(question) || 1;
  const p = norm(previous) || 1;
  const blended = question.map((x, i) => x / q + (PREVIOUS_QUESTION_WEIGHT * previous[i]) / p);
  const size = norm(blended);
  return size === 0 ? [...question] : blended.map((x) => x / size);
}

/** A piece of a transcript that is embedded to be found, with where it starts. */
export interface Passage {
  /** Its place among the transcript's passages, from 0. */
  seq: number;
  /** Where it starts in the transcript, in characters (not UTF-16 units). */
  start: number;
  text: string;
}

/**
 * About 1,000 weighted characters is some 250 tokens: one remark among a few
 * sentences. Longer passages dilute a remark made in passing into the topic
 * around it (2,000 missed a sentence about dogs in a lecture on smoking, 1,000
 * didn't), and 1,000 costs about 12% more to embed.
 */
export const PASSAGE_SIZE = 1_000;
/** What one passage repeats of the one before, so a remark cut in two is whole in one of them. */
export const PASSAGE_OVERLAP = 200;
/** A break is looked for in the last fifth of a passage. */
const BREAK_WINDOW = 0.2;

const isSpace = (char: string) => /\s/.test(char);

/**
 * Cuts a transcript into overlapping passages of at most `size` weighted
 * characters (Japanese counts four times, as everywhere in the chat). A passage
 * ends after a space when there is one near its end, and the next starts at a
 * word; Japanese has none, so it is cut where the size ends.
 */
export function cutPassages(text: string, { size = PASSAGE_SIZE, overlap = PASSAGE_OVERLAP } = {}): Passage[] {
  if (!(size > 0) || !(overlap >= 0) || overlap >= size) throw new Error("A passage needs a size above its overlap.");

  const chars = Array.from(text);
  const weights = chars.map((c) => weightedLength(c));
  const passages: Passage[] = [];

  let from = 0;
  while (from < chars.length) {
    let to = from;
    let weight = 0;
    // A passage holds at least one character, whatever it weighs.
    while (to < chars.length && (to === from || weight + weights[to] <= size)) weight += weights[to++];

    if (to < chars.length) {
      const earliest = to - Math.floor((to - from) * BREAK_WINDOW);
      for (let at = to; at > earliest; at--) {
        if (isSpace(chars[at - 1])) {
          to = at;
          break;
        }
      }
    }

    const piece = chars.slice(from, to).join("");
    if (piece.trim()) passages.push({ seq: passages.length, start: from, text: piece });
    if (to >= chars.length) break;

    // Step back over the overlap, then forward to a word start if one is in it.
    let next = to;
    let repeated = 0;
    while (next > from + 1 && repeated + weights[next - 1] <= overlap) repeated += weights[--next];
    for (let at = next; at < to; at++) {
      if (isSpace(chars[at - 1])) {
        next = at;
        break;
      }
    }
    from = next;
  }
  return passages;
}
