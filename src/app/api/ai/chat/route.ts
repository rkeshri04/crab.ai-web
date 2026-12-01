import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { AI_STREAM_ERROR_MARKER, aiChatRequestSchema, type AiChatError, type ChatMessage } from "@/lib/validation";
import { askWorker } from "@/server/ai";
import { getCurrentUser } from "@/server/auth";
import { getRecordingDetail } from "@/server/queries";

/** The reply when the filtered transcript is empty. */
const CONTENT_REMOVED = "[Content removed due to inappropriate language.]";
const MAX_BODY_BYTES = 16 * 1024;

// Answers stream, so a long one can take minutes; the limit is for the whole response.
export const maxDuration = 300;

const EMPTY_REPLY = "I'm sorry, I couldn't generate a response.";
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
  const { recordingId, message } = parsed.data;

  // Transcript and history, as the user (RLS); a foreign or unknown id reads as not found.
  const detail = await getRecordingDetail(recordingId).catch((error: unknown) => {
    console.error("AI chat: failed to load recording", error);
    return undefined;
  });
  if (detail === undefined) return reply({ error: "Couldn't load this recording. Try again." }, 500);
  if (detail === null) return reply({ error: "Recording not found." }, 404);

  const supabase = await createClient();
  const { data: cleanTranscript, error: filterError } = await supabase.rpc("filter_inappropriate_words", {
    p_text: detail.transcript,
  });
  if (filterError) {
    console.error("AI chat: profanity filter failed", filterError);
    return reply({ error: "AI error" }, 500);
  }

  const history: ChatMessage[] = [...detail.messages, { role: "user", message }];

  const userId = user.id;
  // No explicit conflict target: PostgREST upserts on the table's primary key.
  async function save(assistant: string) {
    const messages: ChatMessage[] = [...history, { role: "assistant", message: assistant }];
    const { error } = await supabase
      .from("ai_conversations")
      .upsert({ recording_id: recordingId, user_id: userId, messages });
    if (error) console.error("AI chat: failed to save the conversation", error);
    return !error;
  }
  const encoder = new TextEncoder();

  if (!(cleanTranscript ?? "").trim()) {
    const saved = await save(CONTENT_REMOVED);
    return new Response(CONTENT_REMOVED + (saved ? "" : AI_STREAM_ERROR_MARKER + "Couldn't save this conversation."), { headers: STREAM_HEADERS });
  }

  // The history already ends with the new message.
  const result = await askWorker({ userId: user.id, transcript: cleanTranscript ?? "", history, message });
  if ("error" in result) return reply({ error: result.error }, result.status);

  // Pass the answer through as it arrives, keep a copy, and save the whole
  // conversation once it is complete.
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
          assistant = EMPTY_REPLY;
          controller.enqueue(encoder.encode(EMPTY_REPLY));
        }
        if (!(await save(assistant))) controller.enqueue(encoder.encode(AI_STREAM_ERROR_MARKER + "Couldn't save this conversation."));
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
