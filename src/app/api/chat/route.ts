import { after } from "next/server";
import { chatHistory, CHAT_HISTORY_MESSAGES } from "@/lib/chat/chat-context";
import { chatStreamHeaderLine } from "@/lib/chat/chat-stream";
import { createClient } from "@/lib/supabase/server";
import { AI_EMPTY_REPLY, AI_STREAM_ERROR_MARKER, chatAnswerContextSchema, chatRouteSchema, storedMentionsSchema } from "@/lib/validation";
import { askChatWorker } from "@/server/ai";
import { errorReply, readAiRequest, STREAM_HEADERS } from "@/server/ai-request";
import { chatFailed, logChatError } from "@/server/chat-errors";
import { buildChatContext } from "@/server/load-chat-context";
import { indexMissingRecordings } from "@/server/write-recording-index";

// Answers stream, so a long one can take minutes; the limit is for the whole response.
export const maxDuration = 300;

const FAILED = "Couldn't answer this question. Try again.";
const NOTHING_COVERED = "There are no recordings in what you mentioned. Mention something else and ask again.";
const INTERRUPTED = "The answer was interrupted. Please try again.";
const SAVE_FAILED = "Couldn't save this answer.";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * POST /api/chat  { chatId, today? } → the answer to the chat's unanswered question, as
 * a text stream (see lib/chat-stream) | { error }
 *
 * The browser sends no text: the question, history, lectures, marks and Planner are read
 * here as the signed-in user (RLS). `today` is its local date, for what is due. The question is claimed first, which counts it
 * against the day's limit and lets only one answer be written at a time. Every
 * way out stores the answer or releases the claim, except a caller who leaves
 * mid-answer: then stopChatAnswer keeps the partial text, or the claim expires.
 */
export async function POST(request: Request) {
  const checked = await readAiRequest(request, chatRouteSchema);
  if (checked.refusal) return checked.refusal;
  const { user, input } = checked;
  const { chatId } = input;
  // A tab opened before it was sent has only the server's date to go by.
  const today = input.today ?? new Date().toISOString().slice(0, 10);

  const supabase = await createClient();
  const claim = await supabase.rpc("claim_chat_answer", { p_chat_id: chatId });
  if (claim.error) {
    const { error, status } = chatFailed("claim_chat_answer", claim.error, FAILED);
    return errorReply(error, status);
  }
  const token = claim.data;

  /** Releases the claim, leaving the question to be retried. */
  async function release() {
    const { error } = await supabase.rpc("finish_chat_answer", { p_chat_id: chatId, p_token: token, p_content: "" });
    if (error) logChatError("Releasing a chat answer", error);
  }
  async function giveUp(error: string, status: number) {
    await release();
    return errorReply(error, status);
  }

  try {
    const { question, mentions, history, previousQuestion, previous } = await readQuestion(supabase, chatId);
    const context = await buildChatContext(supabase, mentions, today, { userId: user.id, question, previousQuestion, previous });
    if (!context) return await giveUp(NOTHING_COVERED, 422);

    const result = await askChatWorker({
      userId: user.id,
      chatId,
      sources: context.sources,
      catalog: context.catalog,
      marks: context.marks,
      planner: context.planner,
      history,
      message: question,
      signal: request.signal,
    });
    if ("error" in result) return await giveUp(result.error, result.status);
    // The caller left before getting the token, so nothing else can release the claim early.
    if (request.signal.aborted) {
      await result.stream.cancel();
      return await giveUp(FAILED, 500);
    }

    // Once the answer is sent, so indexing never competes with it for the worker.
    after(() => indexMissingRecordings(supabase, user.id));

    const header = chatStreamHeaderLine({ token, context: context.context });
    return new Response(
      answerStream(header, result.stream, {
        async store(content) {
          const { data, error } = await supabase.rpc("finish_chat_answer", {
            p_chat_id: chatId,
            p_token: token,
            p_content: content,
            p_status: "complete",
            p_context: context.context,
          });
          if (error) logChatError("Saving a chat answer", error);
          return data === true;
        },
        release,
      }),
      { headers: STREAM_HEADERS },
    );
  } catch (error) {
    console.error("Chat: failed to answer", error);
    return await giveUp(FAILED, 500);
  }
}

/** The claimed question, what it mentions and the conversation before it. */
async function readQuestion(supabase: Supabase, chatId: string) {
  const { data, error } = await supabase
    .from("chat_messages")
    .select("role, content, mentions, context")
    .eq("chat_id", chatId)
    .order("seq", { ascending: false })
    // Extra, because unanswered questions are left out of the history.
    .limit(1 + 2 * CHAT_HISTORY_MESSAGES);
  if (error) throw new Error(`Failed to load chat messages: ${error.message}`);
  const [question, ...earlier] = data;
  if (question?.role !== "user") throw new Error("The claimed chat doesn't end with a question.");

  // What the last answer used, and the question it answered, so a follow-up keeps its lectures. A report that doesn't parse is none.
  const answered = earlier.findIndex((m) => m.role === "assistant");
  const report = chatAnswerContextSchema.safeParse(earlier[answered]?.context);
  const previousQuestion = answered >= 0 && earlier[answered + 1]?.role === "user" ? earlier[answered + 1].content : undefined;

  return {
    question: question.content,
    // Strict: reading malformed mentions as none would send every lecture.
    mentions: storedMentionsSchema.parse(question.mentions),
    history: chatHistory(earlier.reverse()),
    previousQuestion,
    previous: report.success ? report.data : null,
  };
}

/** The header line, then the answer as it arrives; stores it once complete. */
function answerStream(
  header: string,
  answer: ReadableStream<Uint8Array>,
  { store, release }: { store: (content: string) => Promise<boolean>; release: () => Promise<void> },
) {
  const reader = answer.getReader();
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  let received = "";
  let left = false;

  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(header));
    },
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        // A cancelled reader also reads as done, but the answer isn't complete.
        if (left) return;
        if (!done) {
          received += decoder.decode(value, { stream: true });
          controller.enqueue(value);
          return;
        }
        received += decoder.decode();
        if (!received.trim()) {
          received = AI_EMPTY_REPLY;
          controller.enqueue(encoder.encode(AI_EMPTY_REPLY));
        }
        if (!(await store(received))) controller.enqueue(encoder.encode(AI_STREAM_ERROR_MARKER + SAVE_FAILED));
        controller.close();
      } catch (error) {
        if (left) return;
        console.error("Chat: the answer stream failed", error);
        await release();
        controller.enqueue(encoder.encode(AI_STREAM_ERROR_MARKER + INTERRUPTED));
        controller.close();
      }
    },
    // Releasing here would take the claim away from the Stop that is saving the partial answer.
    cancel(reason) {
      left = true;
      return reader.cancel(reason);
    },
  });
}
