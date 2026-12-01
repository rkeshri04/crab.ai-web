import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { aiChatRequestSchema, type AiChatResponse, type ChatMessage } from "@/lib/validation";
import { askWorker } from "@/server/ai";
import { getCurrentUser } from "@/server/auth";
import { getRecordingDetail } from "@/server/queries";

/** The reply when the filtered transcript is empty. */
const CONTENT_REMOVED = "[Content removed due to inappropriate language.]";
const MAX_BODY_BYTES = 16 * 1024;

export const maxDuration = 60;

function reply(body: AiChatResponse, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * POST /api/ai/chat  { recordingId, message } → { response } | { error }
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

  let assistant: string;
  if (!(cleanTranscript ?? "").trim()) {
    assistant = CONTENT_REMOVED;
  } else {
    // The history already ends with the new message.
    const result = await askWorker({ userId: user.id, transcript: cleanTranscript ?? "", history, message });
    if ("error" in result) return reply({ error: result.error }, result.status);
    assistant = result.response;
  }

  const messages: ChatMessage[] = [...history, { role: "assistant", message: assistant }];
  // No explicit conflict target: PostgREST upserts on the table's primary key.
  const { error: saveError } = await supabase
    .from("ai_conversations")
    .upsert({ recording_id: recordingId, user_id: user.id, messages });
  if (saveError) {
    // The reply is still shown with the save failure in the error line.
    console.error("AI chat: failed to save the conversation", saveError);
    return reply({ response: assistant, error: "Couldn't save this conversation." });
  }

  return reply({ response: assistant });
}
