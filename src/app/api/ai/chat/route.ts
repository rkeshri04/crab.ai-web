import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { AI_EMPTY_REPLY, AI_STREAM_ERROR_MARKER, SUMMARIZE_PROMPT, aiChatRequestSchema, type AiChatError, type ChatMessage } from "@/lib/validation";
import { askWorker } from "@/server/ai";
import { getCurrentUser } from "@/server/auth";
import { getAiContext } from "@/server/queries";
import { cacheSummary } from "@/server/summary";

/** The reply when the filtered transcript is empty. */
const CONTENT_REMOVED = "[Content removed due to inappropriate language.]";
const MAX_BODY_BYTES = 16 * 1024;

// Answers stream, so a long one can take minutes; the limit is for the whole response.
export const maxDuration = 300;

const STREAM_HEADERS = { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

function reply(body: AiChatError, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * POST /api/ai/chat  { recordingId, message } → the answer as a text stream | { error }
 *
 * The AI assistant's only entry point. The browser sends just the recording id
 * and the new message; the transcript and the stored conversation are read
 * here as the signed-in user (RLS), the profanity filter runs in the database,
 * and only this server holds the worker's secret. The conversation is saved
 * here too, so the browser never writes ai_conversations directly.
 */
export async function POST(request: Request) {
  // CSRF defense in depth: the session cookie is SameSite=Lax and the JSON
  // content type forces a CORS preflight, but also require a same-origin caller.
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) {
    return reply({ error: "Forbidden" }, 403);
  }
  if (!(request.headers.get("Content-Type") ?? "").toLowerCase().startsWith("application/json")) {
    return reply({ error: "Content-Type must be application/json." }, 415);
  }

  const user = await getCurrentUser();
  if (!user) return reply({ error: "User not authenticated" }, 401);

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return reply({ error: "Request too large." }, 413);
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return reply({ error: "Invalid request." }, 400);
  }
  const parsed = aiChatRequestSchema.safeParse(json);
  if (!parsed.success) return reply({ error: parsed.error.issues[0]?.message ?? "Invalid request." }, 400);
  const { recordingId, action } = parsed.data;
  // The Summarize button always asks the same question, so its answer can be cached.
  const message = action === "summarize" ? SUMMARIZE_PROMPT : parsed.data.message;

  // Filtered transcript, cached summary and history, as the user (RLS); a foreign
  // or unknown id reads as not found.
  const context = await getAiContext(recordingId).catch((error: unknown) => {
    console.error("AI chat: failed to load the recording", error);
    return undefined;
  });
  if (context === undefined) return reply({ error: "Couldn't load this recording. Try again." }, 500);
  if (context === null) return reply({ error: "Recording not found." }, 404);

  const supabase = await createClient();
  const userId = user.id;
  const encoder = new TextEncoder();
  const saveFailed = AI_STREAM_ERROR_MARKER + "Couldn't save this conversation.";

  // No explicit conflict target: PostgREST upserts on the table's primary key.
  async function save(assistant: string) {
    const messages: ChatMessage[] = [...context!.messages, { role: "user", message }, { role: "assistant", message: assistant }];
    const { error } = await supabase.from("ai_conversations").upsert({ recording_id: recordingId, user_id: userId, messages });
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

  // A summary doesn't depend on the chat so far; leaving the history out keeps
  // it the same every time and the prompt smaller.
  const result = await askWorker({
    userId,
    recordingId,
    transcript: context.transcript,
    history: action === "summarize" ? [] : context.messages,
    message,
  });
  if ("error" in result) return reply({ error: result.error }, result.status);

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
