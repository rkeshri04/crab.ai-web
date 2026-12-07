import "server-only";
import { CHAT_PAGE_SIZE, readChats, type ChatDetail, type ChatPage, type ChatThreadMessage } from "@/lib/chats";
import { dashboardDataSchema, formatDuration, languageBadge, NO_TRANSCRIPT, type DashboardData } from "@/lib/dashboard";
import { toPlanUsage, type PlanUsage } from "@/lib/limits";
import { proposalSource } from "@/lib/planner/match";
import { toPlannerData, type PlannerData } from "@/lib/planner/view";
import { createClient } from "@/lib/supabase/server";
import { joinTranscript } from "@/lib/transcript";
import { trashSchema, type TrashEntry } from "@/lib/trash";
import { chatAnswerContextSchema, idSchema, parseChatMessages, storedMentionsSchema, type ChatMessage } from "@/lib/validation";
import { getCurrentUser } from "./auth";
import { filterChunks, loadChunks } from "./chunks";

export { CHAT_PAGE_SIZE };

/**
 * Server-side reads. Every query runs as the signed-in user, so Row Level
 * Security limits it to their own rows; the explicit user filters are a second
 * layer, not the only one. Items in Trash read as not found everywhere except
 * loadTrash().
 */

/** Folders and recordings for the sidebar and dashboard (one get_dashboard_data call). */
export async function loadDashboard(): Promise<{ data: DashboardData | null; error: string | null }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_dashboard_data");
  if (error) {
    console.error("get_dashboard_data failed", error);
    return { data: null, error: error.message || "Failed to load dashboard data" };
  }
  const parsed = dashboardDataSchema.safeParse(data);
  if (!parsed.success) {
    console.error("get_dashboard_data returned an unexpected shape", parsed.error);
    return { data: null, error: "Failed to load dashboard data" };
  }
  return { data: parsed.data, error: null };
}

/** The Trash entries, newest first (one get_trash call). */
export async function loadTrash(): Promise<{ data: TrashEntry[] | null; error: string | null }> {
  const supabase = await createClient();
  const failed = { data: null, error: "Failed to load Trash" };
  const { data, error } = await supabase.rpc("get_trash");
  if (error) {
    console.error("get_trash failed", error);
    return failed;
  }
  const parsed = trashSchema.safeParse(data);
  if (!parsed.success) {
    console.error("get_trash returned an unexpected shape", parsed.error);
    return failed;
  }
  return { data: parsed.data, error: null };
}

/** The caller's plan and what is used of it (one get_my_limits call). */
export async function loadPlanUsage(): Promise<{ data: PlanUsage | null; error: string | null }> {
  const supabase = await createClient();
  const failed = { data: null, error: "Failed to load your plan and usage" };
  const { data, error } = await supabase.rpc("get_my_limits");
  if (error) {
    console.error("get_my_limits failed", error);
    return failed;
  }
  const usage = toPlanUsage(data);
  if (!usage) {
    console.error("get_my_limits returned an unexpected shape");
    return failed;
  }
  return { data: usage, error: null };
}

/** What one API response holds, for each of the Planner's lists. */
const MAX_PLANNER_ROWS = 1_000;
const LECTURE = "recordings(title, folder_id, created_at, deleted_at)";

/** The caller's Planner: items, exam hints and which lectures are still to be checked. */
export async function loadPlanner(): Promise<{ data: PlannerData | null; error: string | null }> {
  const failed = { data: null, error: "Failed to load your Planner" };
  const user = await getCurrentUser();
  if (!user) return failed;
  const supabase = await createClient();

  const [items, hints, lectures] = await Promise.all([
    supabase
      .from("planner_items")
      .select(`id, type, title, due_date, due_time, date_words, notes, status, done_at, folder_id, recording_id, quote, proposed, ${LECTURE}`)
      .eq("user_id", user.id)
      .neq("status", "dismissed")
      .order("created_at", { ascending: false })
      .limit(MAX_PLANNER_ROWS),
    supabase
      .from("planner_hints")
      .select(`id, text, quote, recording_id, ${LECTURE}`)
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(MAX_PLANNER_ROWS),
    supabase
      .from("recordings")
      .select("id, planner_scans(started_at, finished_at)")
      .eq("user_id", user.id)
      .eq("status", "ready")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(MAX_PLANNER_ROWS),
  ]);
  // Database errors can quote a title or a sentence of a lecture, so only codes are logged.
  const error = items.error ?? hints.error ?? lectures.error;
  if (error) {
    console.error("Failed to load the Planner", error.code);
    return failed;
  }

  const ids = [...new Set(items.data!.flatMap((item) => proposalSource(item.proposed) ?? []))];
  const proposing = ids.length > 0 ? await supabase.from("recordings").select("id, title, deleted_at").in("id", ids) : null;
  if (proposing?.error) {
    console.error("Failed to load the Planner", proposing.error.code);
    return failed;
  }

  const rows = { items: items.data!, hints: hints.data!, lectures: lectures.data!, proposing: proposing?.data ?? [] };
  return { data: toPlannerData(rows, Date.now()), error: null };
}

/** The folder's id as stored, or null when it doesn't exist, isn't the caller's or is in Trash. */
export async function findFolderId(folderId: string): Promise<string | null> {
  const user = await getCurrentUser();
  if (!user) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("folders")
    .select("id")
    .eq("id", folderId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new Error(`Failed to load folder: ${error.message}`);
  return data?.id ?? null;
}

export interface RecordingDetail {
  recording: { id: string; title: string; createdAt: string; duration: string; language: string };
  transcript: string;
  messages: ChatMessage[];
}

/**
 * One recording with its full transcript (all chunks, in order) and its AI
 * conversation, or null when it doesn't exist, isn't the caller's or is in Trash.
 */
export async function getRecordingDetail(recordingId: string): Promise<RecordingDetail | null> {
  const user = await getCurrentUser();
  if (!user) return null;
  const supabase = await createClient();

  const [recording, chunks, conversation] = await Promise.all([
    supabase
      .from("recordings")
      .select("id, title, created_at, duration, language")
      .eq("id", recordingId)
      .eq("user_id", user.id)
      .is("deleted_at", null)
      .maybeSingle(),
    loadChunks(supabase, recordingId),
    supabase.from("ai_conversations").select("messages").eq("recording_id", recordingId).eq("user_id", user.id).maybeSingle(),
  ]);

  if (recording.error) throw new Error(`Failed to load recording: ${recording.error.message}`);
  if (!recording.data) return null;

  // A chunk or conversation failure degrades to the placeholder text or an
  // empty chat instead of failing the whole page.
  if (chunks.error) console.error("Failed to load transcript chunks", recordingId, chunks.error);
  if (conversation.error) console.error("Failed to load AI conversation", recordingId, conversation.error);

  const transcript = joinTranscript(chunks.data ?? []);

  const rec = recording.data;
  return {
    recording: {
      id: rec.id,
      title: rec.title,
      createdAt: rec.created_at,
      duration: formatDuration(rec.duration ?? 0),
      language: languageBadge(rec.language),
    },
    transcript: transcript || NO_TRANSCRIPT,
    messages: parseChatMessages(conversation.data?.messages),
  };
}

export interface AiContext {
  /** The transcript with inappropriate words removed ("" when nothing is left). */
  transcript: string;
  /** The cached summary, if one was generated. */
  summary: string | null;
  /** The stored conversation. */
  messages: ChatMessage[];
}

/**
 * What the AI route needs, or null when the recording doesn't exist, isn't the
 * caller's or is in Trash. Reads one row of filtered transcript (public.recording_ai,
 * filled when the recording was saved), not every chunk. Recordings without
 * that row (still recording, or too long to filter at save time) fall back to
 * filtering the chunks now.
 */
export async function getAiContext(recordingId: string): Promise<AiContext | null> {
  const user = await getCurrentUser();
  if (!user) return null;
  const supabase = await createClient();

  const [recording, cache, conversation] = await Promise.all([
    supabase.from("recordings").select("id").eq("id", recordingId).eq("user_id", user.id).is("deleted_at", null).maybeSingle(),
    supabase.from("recording_ai").select("clean_transcript, summary").eq("recording_id", recordingId).maybeSingle(),
    supabase.from("ai_conversations").select("messages").eq("recording_id", recordingId).eq("user_id", user.id).maybeSingle(),
  ]);

  if (recording.error) throw new Error(`Failed to load recording: ${recording.error.message}`);
  if (!recording.data) return null;
  if (cache.error) throw new Error(`Failed to load the AI cache: ${cache.error.message}`);
  if (conversation.error) console.error("Failed to load AI conversation", recordingId, conversation.error);
  const messages = parseChatMessages(conversation.data?.messages);

  if (cache.data?.clean_transcript != null) {
    return { transcript: cache.data.clean_transcript, summary: cache.data.summary, messages };
  }

  const filtered = await filterChunks(supabase, recordingId);
  return { transcript: filtered ?? NO_TRANSCRIPT, summary: null, messages };
}

/** A page of the caller's chats, most recently used first, starting after the first `offset`. */
export async function loadChats(offset = 0): Promise<{ data: ChatPage | null; error: string | null }> {
  const failed = { data: null, error: "Failed to load your chats" };
  const user = await getCurrentUser();
  if (!user) return failed;
  const { data, error } = await readChats(await createClient(), user.id, offset, CHAT_PAGE_SIZE);
  if (error) {
    console.error("Failed to load chats", error);
    return failed;
  }
  return { data, error: null };
}

/** One chat with all its messages, in order, or null when it doesn't exist or isn't the caller's. */
export async function getChat(chatId: string): Promise<ChatDetail | null> {
  const user = await getCurrentUser();
  if (!user || !idSchema.safeParse(chatId).success) return null;
  const supabase = await createClient();

  // A chat holds at most 500 messages, which fits in one response.
  const [chat, messages] = await Promise.all([
    supabase.from("chats").select("id, title, answer_started_at").eq("id", chatId).eq("user_id", user.id).maybeSingle(),
    supabase.from("chat_messages").select("id, role, content, mentions, context, status").eq("chat_id", chatId).order("seq"),
  ]);
  if (chat.error) throw new Error(`Failed to load chat: ${chat.error.message}`);
  if (!chat.data) return null;
  if (messages.error) throw new Error(`Failed to load chat messages: ${messages.error.message}`);

  return {
    id: chat.data.id,
    title: chat.data.title,
    answerStartedAt: chat.data.answer_started_at,
    messages: messages.data.map((m): ChatThreadMessage => {
      if (m.role === "user") {
        return { id: m.id, role: "user", content: m.content, mentions: storedMentionsSchema.catch([]).parse(m.mentions) };
      }
      // The user's own key can store an answer, so a malformed report is dropped rather than trusted.
      const context = chatAnswerContextSchema.nullable().catch(null).parse(m.context);
      return { id: m.id, role: "assistant", content: m.content, stopped: m.status === "stopped", context };
    }),
  };
}
