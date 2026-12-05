import "server-only";
import { dashboardDataSchema, formatDuration, languageBadge, NO_TRANSCRIPT, type DashboardData } from "@/lib/dashboard";
import { createClient } from "@/lib/supabase/server";
import { joinTranscript } from "@/lib/transcript";
import { trashSchema, type TrashEntry } from "@/lib/trash";
import { chatAnswerContextSchema, idSchema, parseChatMessages, storedMentionsSchema, type ChatAnswerContext, type ChatMessage, type StoredMention } from "@/lib/validation";
import { getCurrentUser } from "./auth";
import { loadChunks } from "./chunks";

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

  const chunks = await loadChunks(supabase, recordingId);
  if (chunks.error) throw new Error(`Failed to load transcript chunks: ${chunks.error.message}`);
  const raw = joinTranscript(chunks.data ?? []);
  if (!raw) return { transcript: NO_TRANSCRIPT, summary: null, messages };

  const filtered = await supabase.rpc("filter_inappropriate_words", { p_text: raw });
  if (filtered.error) throw new Error(`Profanity filter failed: ${filtered.error.message}`);
  return { transcript: filtered.data ?? "", summary: null, messages };
}

export const CHAT_PAGE_SIZE = 20;

export interface ChatListItem {
  id: string;
  title: string;
  /** When the chat was last used. */
  updatedAt: string;
}

/** A page of the caller's chats, most recently used first, starting after the first `offset`. */
export async function loadChats(offset = 0): Promise<{ data: { chats: ChatListItem[]; hasMore: boolean } | null; error: string | null }> {
  const failed = { data: null, error: "Failed to load your chats" };
  const user = await getCurrentUser();
  if (!user) return failed;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("chats")
    .select("id, title, updated_at")
    .eq("user_id", user.id)
    .order("updated_at", { ascending: false })
    .order("id")
    // One more than a page, to know whether another follows.
    .range(offset, offset + CHAT_PAGE_SIZE);
  if (error) {
    console.error("Failed to load chats", error);
    return failed;
  }
  const chats = data.slice(0, CHAT_PAGE_SIZE).map((c) => ({ id: c.id, title: c.title, updatedAt: c.updated_at }));
  return { data: { chats, hasMore: data.length > CHAT_PAGE_SIZE }, error: null };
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
