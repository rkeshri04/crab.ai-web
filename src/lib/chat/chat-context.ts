import { z } from "zod";
import { formatDuration } from "@/lib/dashboard";
import type { ChatAnswerContext, ChatMessage } from "@/lib/validation";

/**
 * Decides how much of each lecture goes with a question about many of them.
 * planChatContext() works from sizes alone, so that only the text that will be
 * sent is read from the database; assembleChatContext() puts that text together.
 *
 * Sizes are "weighted characters", about four to a token.
 */

/** About 100,000 tokens of lecture text, catalog, marks and Planner per question. */
export const CHAT_BUDGET = 400_000;
/**
 * The part of the budget for the Planner (lib/planner/chat.ts). It is set aside
 * whole, so that a changed item never changes how much of a transcript is sent,
 * which would lose the model's cached prompt prefix.
 */
export const CHAT_PLANNER_BUDGET = 10_000;
/** The part for the marked moments (lib/chat/chat-marks.ts), set aside whole for the same reason. */
export const CHAT_MARKS_BUDGET = 10_000;
/** The most of the budget the list of lectures may take; the oldest are left off first. */
export const CHAT_CATALOG_BUDGET = 100_000;
/** A smaller part of a transcript says too little, so older recordings give way instead. */
export const CHAT_MIN_SHARE = 2_000;
/** The part of the budget kept for summaries of the recordings that give way. */
const SUMMARY_FRACTION = 0.25;
const MAX_FOLDER_LABEL = 200;

export const CUT_MARKER = "[… the middle of this transcript is left out …]";
export const SUMMARY_NOTE = "[Only a summary of this lecture is included.]";

/** What get_chat_sources() returns: the recordings a question covers, newest first. */
export const chatSourcesSchema = z.object({
  /** How many are covered; only the newest are listed. */
  total: z.number().int(),
  recordings: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      /** Folder names from the top; empty for Home. */
      path: z.array(z.string()),
      created_at: z.string(),
      duration: z.number(),
      language: z.string(),
      /** Length of the transcript with its times, so slightly more than its plain text. */
      chars: z.number().int(),
      /** Length of the cached summary; 0 when there is none. */
      summary_chars: z.number().int(),
    }),
  ),
});

export type ChatSources = z.infer<typeof chatSourcesSchema>;
export type ChatRecording = ChatSources["recordings"][number];
type Recording = ChatRecording;

/** What get_chat_texts() returns. */
export const chatTextsSchema = z.array(z.object({ id: z.string(), head: z.string(), tail: z.string(), cut: z.boolean() }));

export type ChatTexts = z.infer<typeof chatTextsSchema>;

/** One entry of get_chat_texts()'s argument. */
export type ChatTextRequest = { id: string; head: number; tail: number; timed: true } | { id: string; summary: true };

/** One lecture as the worker receives it. */
export interface ChatSource {
  /** The number the model cites it by. */
  ref: number;
  title: string;
  folder: string;
  date: string;
  text: string;
}

export interface ChatContextPlan {
  catalog: string;
  /** The recordings to send text of, oldest first. */
  included: { recording: Recording; request: ChatTextRequest }[];
  /** Covered recordings with text that won't be sent. */
  leftOut: number;
}

/** Kana, kanji and full-width forms: about a token each, where Latin text has about four characters to one. */
const WIDE_CHARS = /[　-ヿ㐀-䶿一-鿿豈-﫿＀-￯\u{20000}-\u{3ffff}]/gu;
const WIDE_WEIGHT = 4;

export function weightedLength(text: string): number {
  return text.length + (text.match(WIDE_CHARS)?.length ?? 0) * (WIDE_WEIGHT - 1);
}

/** The weight of a transcript that hasn't been read yet, going by the language it was recorded in. */
const languageWeight = (language: string) => (language === "ja" ? WIDE_WEIGHT : 1);

export const transcriptSize = (r: Recording) => r.chars * languageWeight(r.language);
const summarySize = (r: Recording) => r.summary_chars * languageWeight(r.language);
/** A summary stands in for a transcript only if there is one and it is the shorter of the two. */
const hasUsefulSummary = (r: Recording) => r.summary_chars > 0 && r.summary_chars < r.chars;

export function folderLabel(path: readonly string[]): string {
  const label = ["Home", ...path].join(" / ");
  // The nearest folders say the most, so a long path loses its start.
  return label.length <= MAX_FOLDER_LABEL ? label : `…${label.slice(1 - MAX_FOLDER_LABEL)}`;
}

// The server doesn't know the viewer's time zone, so dates are UTC.
const dateLabel = (iso: string) => new Date(iso).toISOString().slice(0, 10);

/** Every covered lecture by name, so "which lectures do I have?" works even when not all their text fits. */
function buildCatalog({ total, recordings }: ChatSources): string {
  if (total === 0) return "There are no lectures yet.";
  const lines: string[] = [];
  let size = 0;
  for (const r of recordings) {
    const line = `- ${r.title} | ${folderLabel(r.path)} | ${dateLabel(r.created_at)} | ${formatDuration(r.duration)}`;
    size += weightedLength(line) + 1;
    if (size > CHAT_CATALOG_BUDGET) break;
    lines.push(line);
  }
  const heading =
    lines.length < total
      ? `Lectures covered: ${total}. Only the newest ${lines.length} are listed.`
      : `Lectures covered: ${total}.`;
  // Oldest first: a new lecture then only adds a line at the end.
  return [heading, ...lines.reverse()].join("\n");
}

/**
 * Splits `budget` so that whatever is small enough gets all it asks for and the
 * rest get equal shares of what is left.
 */
function shareOut<T>(items: readonly T[], sizeOf: (item: T) => number, budget: number): Map<T, number> {
  const shares = new Map<T, number>();
  let left = budget;
  [...items]
    .sort((a, b) => sizeOf(a) - sizeOf(b))
    .forEach((item, i) => {
      const share = Math.min(sizeOf(item), Math.floor(left / (items.length - i)));
      shares.set(item, share);
      left -= share;
    });
  return shares;
}

/**
 * Chooses between the newest recordings, which send their transcripts, and the
 * older ones that send a summary or nothing. All send transcripts unless some
 * share would fall under CHAT_MIN_SHARE.
 */
function chooseRecordings(recordings: readonly Recording[], budget: number) {
  const withText = recordings.filter((r) => r.chars > 0);
  const minimum = (r: Recording) => Math.min(transcriptSize(r), CHAT_MIN_SHARE);
  const needed = withText.reduce((sum, r) => sum + minimum(r), 0);
  if (needed <= budget) return { whole: withText, summarized: [], dropped: 0, summaryCost: 0 };

  const summaries = withText.filter(hasUsefulSummary).reduce((sum, r) => sum + summarySize(r), 0);
  let summaryRoom = Math.min(Math.floor(budget * SUMMARY_FRACTION), summaries);

  let room = budget - summaryRoom;
  let count = 0;
  while (count < withText.length && minimum(withText[count]) <= room) room -= minimum(withText[count++]);

  const summarized: Recording[] = [];
  let summaryCost = 0;
  let dropped = 0;
  for (const r of withText.slice(count)) {
    if (hasUsefulSummary(r) && summarySize(r) <= summaryRoom) {
      summaryRoom -= summarySize(r);
      summaryCost += summarySize(r);
      summarized.push(r);
    } else {
      dropped++;
    }
  }
  return { whole: withText.slice(0, count), summarized, dropped, summaryCost };
}

/**
 * Chooses by a priority order: lectures go in whole while they fit, and the rest
 * send a summary or nothing. A single lecture too long for the whole budget is
 * still sent, shortened, if it is the first choice: it is what the question is
 * about. Unlike chooseRecordings(), no lecture is shortened to make room for
 * another, since a lecture cut in the middle may lose the very thing asked.
 */
function fillInOrder(recordings: readonly Recording[], budget: number) {
  const withText = recordings.filter((r) => r.chars > 0);
  if (withText.reduce((sum, r) => sum + transcriptSize(r), 0) <= budget) {
    return { whole: withText, summarized: [], dropped: 0, summaryCost: 0 };
  }

  const summaries = withText.filter(hasUsefulSummary).reduce((sum, r) => sum + summarySize(r), 0);
  let reserved = Math.min(Math.floor(budget * SUMMARY_FRACTION), summaries);

  let room = budget - reserved;
  const whole: Recording[] = [];
  const rest: Recording[] = [];
  for (const r of withText) {
    const size = transcriptSize(r);
    if (size <= room) {
      room -= size;
      whole.push(r);
    } else if (whole.length === 0) {
      // The first choice is what the question is about, so summaries give up room for it before it is cut.
      whole.push(r);
      reserved = Math.max(0, Math.min(reserved, budget - size));
      room = Math.max(0, budget - size - reserved);
    } else {
      rest.push(r);
    }
  }

  // What the whole lectures left over is free for summaries too.
  let summaryRoom = reserved + room;
  const summarized: Recording[] = [];
  let summaryCost = 0;
  let dropped = 0;
  for (const r of rest) {
    if (hasUsefulSummary(r) && summarySize(r) <= summaryRoom) {
      summaryRoom -= summarySize(r);
      summaryCost += summarySize(r);
      summarized.push(r);
    } else {
      dropped++;
    }
  }
  return { whole, summarized, dropped, summaryCost };
}

/** `recordings` in the order of `order`; those it doesn't name follow, in their own order. */
function inPriorityOrder(recordings: readonly Recording[], order: readonly string[]): Recording[] {
  const place = new Map(order.map((id, i) => [id, i]));
  const last = order.length;
  // Array.sort is stable, so recordings with no place keep their own order.
  return [...recordings].sort((a, b) => (place.get(a.id) ?? last) - (place.get(b.id) ?? last));
}

/** What is left of `total` for the lectures' text. */
const textBudget = (total: number, catalog: string) => total - CHAT_PLANNER_BUDGET - CHAT_MARKS_BUDGET - weightedLength(catalog);

/** Asks for a transcript's start and end with their times, `chars` in all; one that short comes back whole. */
const endsOf = (id: string, chars: number): ChatTextRequest => ({ id, head: Math.ceil(chars / 2), tail: Math.floor(chars / 2), timed: true });

/**
 * Whether every covered lecture can be sent whole within `total`. Only then does
 * today's choice leave nothing out, so a question that fits needs no ranking.
 * Lectures the list doesn't show (past its cap) never fit.
 */
export function fitsWhole(sources: ChatSources, total = CHAT_BUDGET): boolean {
  if (sources.total > sources.recordings.length) return false;
  const budget = textBudget(total, buildCatalog(sources));
  return sources.recordings.reduce((sum, r) => sum + (r.chars > 0 ? transcriptSize(r) : 0), 0) <= budget;
}

/**
 * `total` is lowered only by the routing evaluation, so a small library can stand in for a large one.
 * With `order`, the ids of the lectures a question is about, best first, those lectures are filled
 * first and whole (fillInOrder); without it the newest come first, as chooseRecordings() does.
 */
export function planChatContext(sources: ChatSources, total = CHAT_BUDGET, order?: readonly string[]): ChatContextPlan {
  const catalog = buildCatalog(sources);
  const budget = textBudget(total, catalog);
  const { whole, summarized, dropped, summaryCost } = order
    ? fillInOrder(inPriorityOrder(sources.recordings, order), budget)
    : chooseRecordings(sources.recordings, budget);
  const shares = shareOut(whole, transcriptSize, budget - summaryCost);

  const requests = new Map<Recording, ChatTextRequest>();
  for (const [r, share] of shares) {
    const chars =
      share >= transcriptSize(r)
        ? // Spare room: the length of a recording that isn't saved yet doesn't count what joins its chunks.
          r.chars + Math.ceil(r.chars / 10) + 1_000
        : Math.floor(share / languageWeight(r.language));
    requests.set(r, endsOf(r.id, chars));
  }
  for (const r of summarized) requests.set(r, { id: r.id, summary: true });

  return {
    catalog,
    // Oldest first and the same every time, so follow-ups reuse the model's cached prompt prefix.
    included: sources.recordings
      .filter((r) => requests.has(r))
      .reverse()
      .map((recording) => ({ recording, request: requests.get(recording)! })),
    leftOut: dropped + (sources.total - sources.recordings.length),
  };
}

/** Joins the two ends of a cut transcript. A time that a cut went through would read as another one, so it goes. */
const joinEnds = (head: string, tail: string) =>
  `${head.replace(/\[\d*:?\d*$/, "")}\n\n${CUT_MARKER}\n\n${tail.replace(/^\d*:?\d*\] ?/, "")}`;

/** Numbers the lectures that have text and reports what was used. */
export function assembleChatContext(plan: ChatContextPlan, texts: ChatTexts) {
  const byId = new Map(texts.map((t) => [t.id, t]));
  const sources: ChatSource[] = [];
  const context: ChatAnswerContext = { used: 0, shortened: 0, leftOut: plan.leftOut, sources: {} };

  for (const { recording, request } of plan.included) {
    const found = byId.get(recording.id);
    // Gone since it was listed, or nothing was left after the profanity filter.
    if (!found || !(found.head + found.tail).trim()) continue;

    const summary = "summary" in request;
    const text = summary
      ? `${SUMMARY_NOTE}\n${found.head}`
      : found.cut
        ? joinEnds(found.head, found.tail)
        : found.head;
    const ref = sources.length + 1;
    sources.push({ ref, title: recording.title, folder: folderLabel(recording.path), date: dateLabel(recording.created_at), text });
    context.sources[ref] = recording.id;
    if (summary || found.cut) context.shortened++;
  }
  context.used = sources.length;

  return { sources, catalog: plan.catalog, context };
}

/** Earlier messages sent along with a question. */
export const CHAT_HISTORY_MESSAGES = 10;

/**
 * The conversation before a question, from messages in order. Questions that got
 * no answer are left out, so user and assistant keep taking turns, which models
 * expect.
 */
export function chatHistory(messages: readonly { role: string; content: string }[]): ChatMessage[] {
  const turns: ChatMessage[] = [];
  for (let i = 1; i < messages.length; i++) {
    const question = messages[i - 1];
    const answer = messages[i];
    if (question.role !== "user" || answer.role !== "assistant") continue;
    turns.push({ role: "user", message: question.content }, { role: "assistant", message: answer.content });
  }
  return turns.slice(-CHAT_HISTORY_MESSAGES);
}
