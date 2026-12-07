import "server-only";
import { quotaMessage } from "@/lib/limits";

/** What the chat database functions refuse, as the user reads it, with the HTTP status the route uses. */

export const CHAT_GONE = "That chat no longer exists.";

const FAILURES = new Map([
  ["P0002", { error: CHAT_GONE, status: 404 }],
  ["CH002", { error: "An answer is already being written in this chat.", status: 409 }],
  ["CH003", { error: "There's no question waiting for an answer.", status: 409 }],
  ["CH004", { error: "This chat is full. Start a new one.", status: 409 }],
  ["CH005", { error: "Something you mentioned is no longer available. Remove it and try again.", status: 409 }],
]);

/**
 * Logs a database error without its details, which can quote a failing row and
 * so a question or an answer.
 */
export function logChatError(action: string, error: { code?: string; message?: string }) {
  console.error(`${action} failed`, error.code, error.message);
}

/** Logs the error and returns what to tell the user; `fallback` covers anything unexpected. */
export function chatFailed(action: string, error: { code?: string; message?: string; details?: string | null }, fallback: string) {
  logChatError(action, error);
  const limit = quotaMessage("chat_answers", error);
  if (limit) return { error: limit, status: 429 };
  return FAILURES.get(error.code ?? "") ?? { error: fallback, status: 500 };
}
