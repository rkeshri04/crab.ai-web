import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { ChatAnswerContext, StoredMention } from "@/lib/validation";

/** Saved chats across all recordings, as the screens show them. */

/** How many chats the sidebar lists, and how many more "Show more" adds. */
export const CHAT_PAGE_SIZE = 20;

export interface ChatListItem {
  id: string;
  title: string;
  updatedAt: string;
}

export interface ChatPage {
  /** Most recently used first. */
  chats: ChatListItem[];
  hasMore: boolean;
}

export type ChatThreadMessage =
  | { id: string; role: "user"; content: string; mentions: StoredMention[] }
  | { id: string; role: "assistant"; content: string; stopped: boolean; context: ChatAnswerContext | null };

export interface ChatDetail {
  id: string;
  title: string;
  /** When the answer now being written was asked for; null when none is. It may have been abandoned. */
  answerStartedAt: string | null;
  messages: ChatThreadMessage[];
}

/**
 * The line under an answer saying what it was built from, and, when something
 * didn't fit, what the user can do about it.
 */
export function describeAnswerContext({ used, shortened, leftOut, routed }: ChatAnswerContext) {
  const parts = [used === 0 ? "Used no recordings" : `Used ${used} ${used === 1 ? "recording" : "recordings"}`];
  if (routed && used > 0) parts.push("chosen for your question");
  if (shortened > 0) parts.push(`${shortened} shortened`);
  if (leftOut > 0) parts.push(`${leftOut} left out`);
  return {
    summary: parts.join(" · "),
    hint: shortened > 0 || leftOut > 0 ? "Type @ to choose fewer, so that more of each is read." : null,
  };
}

/** `count` of a user's chats from `offset`. The server and the browser both list them this way. */
export async function readChats(supabase: SupabaseClient<Database>, userId: string, offset: number, count: number) {
  const { data, error } = await supabase
    .from("chats")
    .select("id, title, updated_at")
    .eq("user_id", userId)
    .order("updated_at", { ascending: false })
    .order("id")
    // One more than asked for, to know whether others follow.
    .range(offset, offset + count);
  if (error) return { data: null, error };
  const chats = data.slice(0, count).map((c) => ({ id: c.id, title: c.title, updatedAt: c.updated_at }));
  return { data: { chats, hasMore: data.length > count } satisfies ChatPage, error: null };
}

const TIME_STEPS = [
  { unit: "year", seconds: 365 * 86_400 },
  { unit: "month", seconds: 30 * 86_400 },
  { unit: "week", seconds: 7 * 86_400 },
  { unit: "day", seconds: 86_400 },
  { unit: "hour", seconds: 3_600 },
  { unit: "minute", seconds: 60 },
] as const;

const relativeTime = new Intl.RelativeTimeFormat("en-US", { numeric: "auto" });

/** "2 days ago", "last week". A time ahead of `now` (clocks differ) reads as just now. */
export function formatChatTime(iso: string, now: number) {
  const elapsed = (now - Date.parse(iso)) / 1000;
  const step = TIME_STEPS.find((s) => elapsed >= s.seconds);
  return step ? relativeTime.format(-Math.floor(elapsed / step.seconds), step.unit) : "just now";
}

/**
 * Whether a key press in the question box sends it: Enter alone. Shift+Enter
 * adds a line, and the Enter that confirms an input method's text (Japanese)
 * does neither; Safari reports that one only through keyCode 229.
 */
export function isSendKey(event: { key: string; shiftKey: boolean; isComposing: boolean; keyCode: number }) {
  return event.key === "Enter" && !event.shiftKey && !event.isComposing && event.keyCode !== 229;
}
