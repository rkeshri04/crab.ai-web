import {
  assembleChatContext,
  planChatContext,
  weightedLength,
  type ChatContextPlan,
  type ChatSources,
  type ChatTextRequest,
  type ChatTexts,
} from "@/lib/chat-context";
import { cosineDistance, rankSources, routingOrder } from "@/lib/chat-routing";
import type { Lecture, Question } from "./cases";
import { cacheDir, workersAiModel, type RoutingModel } from "./model";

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

/**
 * Lectures chosen by their index cards: the lectures whose cards are nearest the
 * question go first, whole. A card is written and embedded once for each lecture.
 */
export function cards(library: readonly Lecture[], model: RoutingModel): Strategy {
  const sources = chatSources(library);
  const cardChars: number[] = [];
  const questionChars: number[] = [];
  let vectors: Promise<Map<string, number[]>> | undefined;

  /** Written when first needed, so a run of `today` never asks a model. */
  const cardVectors = () =>
    (vectors ??= (async () => {
      const written = [];
      for (const lecture of library) written.push(await model.card(lecture.transcript));
      cardChars.push(...written.map((card) => weightedLength(card)));
      const embedded = await model.embed(written);
      return new Map(library.map((lecture, i) => [lecture.name, embedded[i]]));
    })());

  return {
    name: "cards",
    async choose({ question }, budget) {
      const byLecture = await cardVectors();
      const [query] = await model.embed([question]);
      questionChars.push(weightedLength(question));

      const ranked = rankSources(
        library.map((lecture) => ({ id: lecture.name, card: cosineDistance(query, byLecture.get(lecture.name)!), passage: null })),
      );
      const order = routingOrder({ recordings: sources.recordings, ranked, total: budget });
      return sentBy(library, planChatContext(sources, budget, order));
    },
    notes: () => [
      `Characters embedded: ${average(cardChars)} per lecture (its card), ${average(questionChars)} per question`,
    ],
  };
}

/** What a strategy needs to know about the run, beside the library. */
export interface RunContext {
  /** The folder of the cases, where answers from the model are kept. */
  casesDir: string;
}

export const STRATEGIES: Record<string, (library: readonly Lecture[], run: RunContext) => Strategy> = {
  today,
  cards: (library, { casesDir }) => {
    const { CLOUDFLARE_ACCOUNT_ID: accountId, CLOUDFLARE_API_TOKEN: apiToken } = process.env;
    if (!accountId || !apiToken) throw new Error("Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN to run this strategy.");
    return cards(library, workersAiModel({ accountId, apiToken, cache: cacheDir(casesDir) }));
  },
};
