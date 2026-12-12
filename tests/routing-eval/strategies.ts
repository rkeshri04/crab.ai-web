import {
  assembleChatContext,
  planChatContext,
  type ChatSources,
  type ChatTextRequest,
  type ChatTexts,
} from "@/lib/chat-context";
import type { Lecture, Question } from "./cases";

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

/** The app as it is: the newest lectures, whatever the question asks. */
export function today(library: readonly Lecture[]): Strategy {
  return {
    name: "today",
    async choose(_question, budget) {
      const plan = planChatContext(chatSources(library), budget);
      const texts = chatTexts(library, plan.included.map((i) => i.request));
      const { sources, context } = assembleChatContext(plan, texts);
      const cut = new Set(texts.filter((t) => t.cut).map((t) => t.id));
      const summarized = new Set(plan.included.filter((i) => "summary" in i.request).map((i) => i.recording.id));

      return sources.map((source) => {
        const lecture = context.sources[source.ref];
        return { lecture, how: summarized.has(lecture) ? "summary" : cut.has(lecture) ? "shortened" : "whole", text: source.text };
      });
    },
  };
}

export const STRATEGIES: Record<string, (library: readonly Lecture[]) => Strategy> = { today };
