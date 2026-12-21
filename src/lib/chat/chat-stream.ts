import { z } from "zod";
import { AI_STREAM_ERROR_MARKER, chatAnswerContextSchema, idSchema } from "@/lib/validation";

/**
 * The text stream POST /api/chat answers with:
 *
 *   one line of JSON   { token, context }
 *   the answer         as it arrives
 *   optionally         AI_STREAM_ERROR_MARKER and a message for the error line
 *
 * Failures before the stream starts are a JSON `{ error }` with an error status.
 */

const chatStreamHeaderSchema = z.object({
  /** The claim on the question; stopChatAnswer needs it to keep a partial answer. */
  token: idSchema,
  context: chatAnswerContextSchema,
});

export type ChatStreamHeader = z.infer<typeof chatStreamHeaderSchema>;

export const chatStreamHeaderLine = (header: ChatStreamHeader) => `${JSON.stringify(header)}\n`;

export interface ChatStream {
  /** Null until the whole first line has arrived. */
  header: ChatStreamHeader | null;
  /** The answer so far. */
  text: string;
  error: string | null;
}

/**
 * Reads everything received so far, so it can be called again as more arrives.
 * Throws if the first line isn't a header.
 */
export function parseChatStream(received: string): ChatStream {
  const end = received.indexOf("\n");
  if (end === -1) return { header: null, text: "", error: null };
  const header = chatStreamHeaderSchema.parse(JSON.parse(received.slice(0, end)));
  const [text, error] = received.slice(end + 1).split(AI_STREAM_ERROR_MARKER);
  return { header, text, error: error ?? null };
}
