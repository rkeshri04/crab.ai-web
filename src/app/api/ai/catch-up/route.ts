import { createClient } from "@/lib/supabase/server";
import { AI_EMPTY_REPLY, AI_STREAM_ERROR_MARKER, CATCH_UP_PROMPT, catchUpRequestSchema } from "@/lib/validation";
import { askWorker } from "@/server/ai";
import { errorReply, readAiRequest, STREAM_HEADERS } from "@/server/ai-request";
import { filterRecentChunks } from "@/server/chunks";
import { consumeQuota } from "@/server/quota";

/** As for the other answers, though this one is short. */
export const maxDuration = 300;

/**
 * POST /api/ai/catch-up  { recordingId, minutes } → the answer as a text stream | { error }
 *
 * Summarizes the last few minutes said in a recording, for a student who lost
 * track while it is being made. Reads the text as the signed-in user (RLS) and
 * counts as a question about the recording. The answer isn't saved.
 */
export async function POST(request: Request) {
  const checked = await readAiRequest(request, catchUpRequestSchema);
  if (checked.refusal) return checked.refusal;
  const { user, input } = checked;
  const { recordingId, minutes } = input;
  const supabase = await createClient();

  const recording = await supabase.from("recordings").select("id").eq("id", recordingId).eq("user_id", user.id).is("deleted_at", null).maybeSingle();
  if (recording.error) {
    console.error("Catch-up: failed to load the recording", recording.error);
    return errorReply("Couldn't load this recording. Try again.", 500);
  }
  if (!recording.data) return errorReply("Recording not found.", 404);

  let transcript: string;
  try {
    transcript = await filterRecentChunks(supabase, recordingId, minutes * 60);
  } catch (error) {
    console.error("Catch-up: failed to load the transcript", error);
    return errorReply("Couldn't load this recording. Try again.", 500);
  }
  if (!transcript) return errorReply("There is nothing to catch up on yet.", 409);

  const refused = await consumeQuota(supabase, "recording_answers");
  if (refused) return errorReply(refused.error, refused.status);

  const result = await askWorker({ userId: user.id, recordingId, transcript, history: [], message: CATCH_UP_PROMPT, thinking: false });
  if ("error" in result) return errorReply(result.error, result.status);

  const reader = result.stream.getReader();
  const encoder = new TextEncoder();
  let empty = true;
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (!done) {
          empty = false;
          controller.enqueue(value);
          return;
        }
        if (empty) controller.enqueue(encoder.encode(AI_EMPTY_REPLY));
      } catch (error) {
        console.error("Catch-up: the answer stream failed", error);
        controller.enqueue(encoder.encode(AI_STREAM_ERROR_MARKER + "The answer was interrupted. Please try again."));
      }
      controller.close();
    },
    cancel: (reason) => reader.cancel(reason),
  });
  return new Response(body, { headers: STREAM_HEADERS });
}
