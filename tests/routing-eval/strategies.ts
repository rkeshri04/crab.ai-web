import {
  assembleChatContext,
  planChatContext,
  weightedLength,
  type ChatContextPlan,
  type ChatSources,
  type ChatTextRequest,
  type ChatTexts,
} from "@/lib/chat-context";
import { PASSAGE_OVERLAP, PASSAGE_SIZE, PASSAGE_WEIGHT, RANK_CONSTANT, cosineDistance, cutPassages, rankSources, routingOrder, type FusionOptions } from "@/lib/chat-routing";
import type { Lecture, Question } from "./cases";
import path from "node:path";
import { cacheDir, deployedWorkerModel, workersAiModel, type RoutingModel } from "./model";

/**
 * Ways of choosing what a question sends. Each returns the lecture text the
 * model would read, so scoring can look for the answer in it.
 */

export interface Sent {
  lecture: string;
  /** shortened: its start and end only. summary: its stored summary instead of the transcript. */
  how: "whole" | "shortened" | "summary";
  text: string;
}

export interface Strategy {
  name: string;
  choose(question: Question, budget: number): Promise<Sent[]>;
  /** What the run cost or found, for the report: lines of text, after the questions were chosen for. */
  notes?(): string[];
}

/** get_chat_sources() lists at most this many, newest first. */
const MAX_LISTED = 500;
/** get_chat_texts() never asks for more than this of either end. */
const MAX_END = 1_000_000 - 200;

/** Postgres counts characters, not UTF-16 units, so text is cut by code points as it is. */
const codePoints = (text: string) => Array.from(text);

/** What get_chat_sources() returns for the library: newest first, ties by id. */
export function chatSources(library: readonly Lecture[]): ChatSources {
  const recordings = [...library]
    .sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name))
    .map((l) => ({
      id: l.name,
      title: l.title,
      path: l.folder,
      created_at: `${l.date}T12:00:00.000Z`,
      duration: Math.round(l.minutes * 60),
      language: l.language,
      chars: codePoints(l.transcript).length,
      summary_chars: l.summary ? codePoints(l.summary).length : 0,
    }));
  return { total: recordings.length, recordings: recordings.slice(0, MAX_LISTED) };
}

/** What get_chat_texts() returns: a transcript's two ends, whole when it is short enough, or the summary. */
export function chatTexts(library: readonly Lecture[], requests: readonly ChatTextRequest[]): ChatTexts {
  const byName = new Map(library.map((l) => [l.name, l]));
  return requests.flatMap((request): ChatTexts => {
    const lecture = byName.get(request.id);
    if (!lecture) return [];
    if ("summary" in request) return lecture.summary ? [{ id: lecture.name, head: lecture.summary, tail: "", cut: false }] : [];

    const head = Math.min(Math.max(request.head, 0), MAX_END);
    const tail = Math.min(Math.max(request.tail, 0), MAX_END);
    const chars = codePoints(lecture.transcript);
    if (chars.length <= head + tail) return [{ id: lecture.name, head: lecture.transcript, tail: "", cut: false }];
    return [{ id: lecture.name, head: chars.slice(0, head).join(""), tail: chars.slice(chars.length - tail).join(""), cut: true }];
  });
}

/** What a plan sends: the text the model would read of each lecture, and how much of it. */
function sentBy(library: readonly Lecture[], plan: ChatContextPlan): Sent[] {
  const texts = chatTexts(library, plan.included.map((i) => i.request));
  const { sources, context } = assembleChatContext(plan, texts);
  const cut = new Set(texts.filter((t) => t.cut).map((t) => t.id));
  const summarized = new Set(plan.included.filter((i) => "summary" in i.request).map((i) => i.recording.id));

  return sources.map((source) => {
    const lecture = context.sources[source.ref];
    return { lecture, how: summarized.has(lecture) ? "summary" : cut.has(lecture) ? "shortened" : "whole", text: source.text };
  });
}

/** The app as it is: the newest lectures, whatever the question asks. */
export function today(library: readonly Lecture[]): Strategy {
  return {
    name: "today",
    async choose(_question, budget) {
      return sentBy(library, planChatContext(chatSources(library), budget));
    },
  };
}

const average = (values: readonly number[]) => (values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : 0);

/** How a lecture's transcript is cut for the passage ranking. */
export interface PassageOptions {
  size?: number;
  overlap?: number;
  /** How the card ranking and the passage ranking are merged. */
  fusion?: FusionOptions;
  /** No card is written, embedded or ranked: only passages find a lecture. */
  withoutCards?: boolean;
}

/**
 * Lectures chosen by what is nearest the question, whole and in that order. A
 * card is written and embedded once for each lecture; with `passages`, so are
 * the pieces of its transcript, and the nearest piece votes for its lecture.
 */
function routed(library: readonly Lecture[], model: RoutingModel, name: string, passages?: PassageOptions): Strategy {
  const sources = chatSources(library);
  const cardChars: number[] = [];
  const passageChars: number[] = [];
  const passageCounts: number[] = [];
  const questionChars: number[] = [];

  interface Index {
    card: number[] | null;
    passages: number[][];
  }
  let indexes: Promise<Map<string, Index>> | undefined;

  /** Written when first needed, so a run of `today` never asks a model. */
  const index = () =>
    (indexes ??= (async () => {
      const cards: string[] = [];
      if (!passages?.withoutCards) for (const lecture of library) cards.push(await model.card(lecture.transcript));
      cardChars.push(...cards.map((card) => weightedLength(card)));

      // Every text goes in one call, which the model splits into batches.
      const cut = library.map((lecture) => (passages ? cutPassages(lecture.transcript, passages) : []));
      const texts = [...cards, ...cut.flatMap((pieces) => pieces.map((piece) => piece.text))];
      const vectors = await model.embed(texts);

      let next = cards.length;
      const byLecture = new Map<string, Index>();
      library.forEach((lecture, i) => {
        const own = vectors.slice(next, (next += cut[i].length));
        passageCounts.push(own.length);
        passageChars.push(cut[i].reduce((sum, piece) => sum + weightedLength(piece.text), 0));
        byLecture.set(lecture.name, { card: cards.length ? vectors[i] : null, passages: own });
      });
      return byLecture;
    })());

  return {
    name,
    async choose({ question }, budget) {
      const byLecture = await index();
      const [query] = await model.embed([question]);
      questionChars.push(weightedLength(question));

      const ranked = rankSources(
        library.map((lecture) => {
          const { card, passages: own } = byLecture.get(lecture.name)!;
          const nearest = own.length ? Math.min(...own.map((vector) => cosineDistance(query, vector))) : null;
          return { id: lecture.name, card: card ? cosineDistance(query, card) : null, passage: nearest };
        }),
        passages?.fusion,
      );
      const order = routingOrder({ recordings: sources.recordings, ranked, total: budget });
      return sentBy(library, planChatContext(sources, budget, order));
    },
    notes: () => [
      `Characters embedded: ${passages?.withoutCards ? "no card" : `${average(cardChars)} per lecture (its card)`}${
        passages ? ` and ${average(passageChars)} (its ${average(passageCounts)} passages)` : ""
      }, ${average(questionChars)} per question`,
      ...(passages
        ? [
            `Passages: up to ${passages.size ?? PASSAGE_SIZE} weighted characters, ${passages.overlap ?? PASSAGE_OVERLAP} repeated`,
            `Fusion: passages count ${passages.fusion?.weights?.[1] ?? PASSAGE_WEIGHT} times, rank constant ${passages.fusion?.constant ?? RANK_CONSTANT}`,
          ]
        : []),
    ],
  };
}

/** Lectures chosen by their index cards alone. */
export const cards = (library: readonly Lecture[], model: RoutingModel): Strategy => routed(library, model, "cards");

/** Lectures chosen by their index cards and the passages of their transcripts. */
export const cardsAndPassages = (library: readonly Lecture[], model: RoutingModel, passages: PassageOptions = {}): Strategy =>
  routed(library, model, "cards+passages", passages);

/** What a strategy needs to know about the run, beside the library. */
export interface RunContext {
  /** The folder of the cases, where answers from the model are kept. */
  casesDir: string;
}

/** A number from the environment, or undefined when it is unset. */
function numberFrom(name: string, whole = true): number | undefined {
  const raw = process.env[name];
  if (!raw) return undefined;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || (whole && !Number.isInteger(value))) {
    throw new Error(`${name} must be a ${whole ? "whole " : ""}number.`);
  }
  return value;
}

function passageOptions(): PassageOptions {
  return {
    size: numberFrom("ROUTING_EVAL_PASSAGE_SIZE"),
    overlap: numberFrom("ROUTING_EVAL_PASSAGE_OVERLAP"),
    fusion: {
      weights: [1, numberFrom("ROUTING_EVAL_PASSAGE_WEIGHT", false) ?? PASSAGE_WEIGHT],
      constant: numberFrom("ROUTING_EVAL_RANK_CONSTANT", false),
    },
  };
}

/** ROUTING_EVAL_TARGET=worker asks the deployed worker the app is set to, instead of Workers AI directly. */
export const onDeployedWorker = () => process.env.ROUTING_EVAL_TARGET === "worker";

function workersModel(casesDir: string) {
  if (onDeployedWorker()) {
    // CRAB_AI_WORKER_URL and CRAB_AI_WORKER_SECRET, as the app reads them; no Cloudflare token is needed.
    process.loadEnvFile(path.join(import.meta.dirname, "../../.env"));
    return deployedWorkerModel();
  }
  const { CLOUDFLARE_ACCOUNT_ID: accountId, CLOUDFLARE_API_TOKEN: apiToken } = process.env;
  if (!accountId || !apiToken) throw new Error("Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN to run this strategy.");
  return workersAiModel({ accountId, apiToken, cache: cacheDir(casesDir) });
}

/** Lectures chosen by the passages of their transcripts alone: no card is written. */
export const passagesOnly = (library: readonly Lecture[], model: RoutingModel, passages: PassageOptions = {}): Strategy =>
  routed(library, model, "passages-only", { ...passages, withoutCards: true });

export const STRATEGIES: Record<string, (library: readonly Lecture[], run: RunContext) => Strategy> = {
  today,
  cards: (library, { casesDir }) => cards(library, workersModel(casesDir)),
  // ROUTING_EVAL_PASSAGE_SIZE and _OVERLAP try other cuts (cutPassages() refuses ones that never end); _PASSAGE_WEIGHT and _RANK_CONSTANT other fusions.
  "cards+passages": (library, { casesDir }) => cardsAndPassages(library, workersModel(casesDir), passageOptions()),
  "passages-only": (library, { casesDir }) => passagesOnly(library, workersModel(casesDir), passageOptions()),
};
