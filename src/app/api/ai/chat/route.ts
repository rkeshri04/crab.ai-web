import { recordingMarksText } from "@/lib/chat/chat-marks";
import { createClient } from "@/lib/supabase/server";
import { AI_EMPTY_REPLY, AI_STREAM_ERROR_MARKER, SUMMARIZE_PROMPT, aiChatRequestSchema, type ChatMessage } from "@/lib/validation";
import { askWorker } from "@/server/ai";
import { errorReply, readAiRequest, STREAM_HEADERS } from "@/server/ai-request";
import { getAiContext } from "@/server/queries";
import { consumeQuota } from "@/server/quota";
import { cacheSummary } from "@/server/summary";

/** The reply when the filtered transcript is empty. */
const CONTENT_REMOVED = "[Content removed due to inappropriate language.]";

// Answers stream, so a long one can take minutes; the limit is for the whole response.
export const maxDuration = 300;

/**
 * POST /api/ai/chat  { recordingId, message } → the answer as a text stream | { error }
 *
 * The AI assistant's only entry point. The browser sends just the recording id
 * and the new message; the transcript, marks and stored conversation are read
 * here as the signed-in user (RLS), the profanity filter runs in the database,
 * and only this server holds the worker's secret. The conversation is saved
 * here too, so the browser never writes ai_conversations directly. Whatever
 * reaches the model is first counted against the user's plan.
 */
export async function POST(request: Request) {
  const checked = await readAiRequest(request, aiChatRequestSchema);
  if (checked.refusal) return checked.refusal;
  const { user, input } = checked;
  const { recordingId, action } = input;
  // The Summarize button always asks the same question, so its answer can be cached.
  const message = action === "summarize" ? SUMMARIZE_PROMPT : input.message;

  // Filtered transcript, cached summary and history, as the user (RLS); a foreign
  // or unknown id reads as not found.
  const context = await getAiContext(recordingId).catch((error: unknown) => {
    console.error("AI chat: failed to load the recording", error);
    return undefined;
  });
  if (context === undefined) return errorReply("Couldn't load this recording. Try again.", 500);
  if (context === null) return errorReply("Recording not found.", 404);

  const supabase = await createClient();
  const userId = user.id;
  const encoder = new TextEncoder();
  const saveFailed = AI_STREAM_ERROR_MARKER + "Couldn't save this conversation.";

  // Only the new messages are sent: writing back the conversation read above
  // would erase what another tab has saved since.
  async function save(assistant: string) {
    const messages: ChatMessage[] = [{ role: "user", message }, { role: "assistant", message: assistant }];
    const { error } = await supabase.rpc("append_ai_messages", { p_recording_id: recordingId, p_messages: messages });
    if (error) console.error("AI chat: failed to save the conversation", error);
    return !error;
  }

  if (!context.transcript.trim()) {
    const saved = await save(CONTENT_REMOVED);
    return new Response(CONTENT_REMOVED + (saved ? "" : saveFailed), { headers: STREAM_HEADERS });
  }

  // Summarize with a cached summary: no model call at all.
  if (action === "summarize" && context.summary) {
    const saved = await save(context.summary);
    return new Response(context.summary + (saved ? "" : saveFailed), { headers: STREAM_HEADERS });
  }

  // Counted only here, so a stored summary and the fixed replies above are free.
  const refused = await consumeQuota(supabase, action === "summarize" ? "summaries" : "recording_answers");
  if (refused) return errorReply(refused.error, refused.status);

  // A summary doesn't depend on the chat so far; leaving the history out keeps
  // it the same every time and the prompt smaller.
  const transcript = context.timedTranscript ?? context.transcript;
  const result = await askWorker({
    userId,
    recordingId,
    // A summary is stored and shown without times and marks, so it is made without them.
    ...(action === "summarize" ? { transcript: context.transcript } : { transcript, marks: recordingMarksText(transcript, context.marks) }),
    history: action === "summarize" ? [] : context.messages,
    message,
  });
  if ("error" in result) return errorReply(result.error, result.status);

  // Pass the answer through as it arrives, keep a copy, and save the whole
  // conversation (and the summary, for Summarize) once it is complete.
  const reader = result.stream.getReader();
  const decoder = new TextDecoder();
  let assistant = "";
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (!done) {
          assistant += decoder.decode(value, { stream: true });
          controller.enqueue(value);
          return;
        }
        assistant += decoder.decode();
        if (!assistant.trim()) {
          assistant = AI_EMPTY_REPLY;
          controller.enqueue(encoder.encode(AI_EMPTY_REPLY));
        }
        if (action === "summarize") await cacheSummary(supabase, recordingId, assistant);
        if (!(await save(assistant))) controller.enqueue(encoder.encode(saveFailed));
        controller.close();
      } catch (error) {
        console.error("AI chat: the answer stream failed", error);
        controller.enqueue(encoder.encode(AI_STREAM_ERROR_MARKER + "The answer was interrupted. Please try again."));
        controller.close();
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
  return new Response(body, { headers: STREAM_HEADERS });
}
