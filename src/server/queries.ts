import "server-only";
import { CHAT_PAGE_SIZE, readChats, type ChatDetail, type ChatPage, type ChatThreadMessage } from "@/lib/chat/chats";
import { dashboardDataSchema, formatDuration, languageBadge, NO_TRANSCRIPT, type DashboardData, type ProfileSettings } from "@/lib/dashboard";
import { PLANNER_ITEM_COLUMNS, PLANNER_LECTURE, toPlannerData, type PlannerData } from "@/lib/planner/view";
import { createClient } from "@/lib/supabase/server";
import { transcriptParagraphs, withoutTimes, type TranscriptParagraph } from "@/lib/transcript";
import { trashSchema, type TrashEntry } from "@/lib/trash";
import { DEFAULT_LANGUAGE } from "@/lib/utils";
import { chatAnswerContextSchema, idSchema, parseChatMessages, storedMentionsSchema, type ChatMessage } from "@/lib/validation";
import { getCurrentUser } from "./auth";
import { filterChunks, loadChunks, loadMarks } from "./chunks";
import { loadProposingLectures } from "./planner-rows";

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

/**
 * The user's settings. A failed read gives the defaults: a setting is never
 * worth blocking the app for.
 */
export async function loadProfile(): Promise<ProfileSettings> {
  const defaults = { fullName: "", defaultLanguage: DEFAULT_LANGUAGE };
  const user = await getCurrentUser();
  if (!user) return defaults;
  const supabase = await createClient();
  const { data, error } = await supabase.from("profiles").select("full_name, default_language").eq("id", user.id).maybeSingle();
  if (error) {
    console.error("Failed to load the profile", error);
    return defaults;
  }
  return data ? { fullName: data.full_name ?? "", defaultLanguage: data.default_language } : defaults;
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

/** What one API response holds, for each of the Planner's lists. */
const MAX_PLANNER_ROWS = 1_000;

/** The caller's Planner: items, exam hints and which lectures are still to be checked. */
export async function loadPlanner(): Promise<{ data: PlannerData | null; error: string | null }> {
  const failed = { data: null, error: "Failed to load your Planner" };
  const user = await getCurrentUser();
  if (!user) return failed;
  const supabase = await createClient();

  const [items, hints, lectures] = await Promise.all([
    supabase
      .from("planner_items")
      .select(PLANNER_ITEM_COLUMNS)
      .eq("user_id", user.id)
      .neq("status", "dismissed")
      .order("created_at", { ascending: false })
      .limit(MAX_PLANNER_ROWS),
    supabase
      .from("planner_hints")
      .select(`id, text, quote, recording_id, ${PLANNER_LECTURE}`)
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

  const proposing = await loadProposingLectures(supabase, items.data!);
  if (proposing.error) {
    console.error("Failed to load the Planner", proposing.error.code);
    return failed;
  }

  const rows = { items: items.data!, hints: hints.data!, lectures: lectures.data!, proposing: proposing.data };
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

type Supabase = Awaited<ReturnType<typeof createClient>>;

export interface RecordingDetail {
  /** `seconds` is the length that `duration` shows; 0 until the recording is saved. */
  recording: { id: string; title: string; createdAt: string; duration: string; seconds: number; language: string };
  /** Still being read when the page is sent, like the rest; no promise here rejects. */
  transcript: Promise<TranscriptParagraph[]>;
  /** Marked moments in seconds into the recording, earliest first; none when they can't be read. */
  marks: Promise<number[]>;
  /** Null when the conversation couldn't be read, which must not look like an empty one. */
  messages: Promise<ChatMessage[] | null>;
}

/** The AI conversation of one of the user's recordings ([] without one), or null when it can't be read. Never rejects. */
export async function loadConversation(supabase: Supabase, recordingId: string, userId: string): Promise<ChatMessage[] | null> {
  try {
    const { data, error } = await supabase
      .from("ai_conversations")
      .select("messages")
      .eq("recording_id", recordingId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw error;
    return parseChatMessages(data?.messages);
  } catch (error) {
    console.error("Failed to load AI conversation", recordingId, error);
    return null;
  }
}

/** A recording's marked moments, earliest first, or null when they can't be read. Never rejects. */
async function readMarks(supabase: Supabase, recordingId: string): Promise<number[] | null> {
  try {
    const { data, error } = await loadMarks(supabase, recordingId);
    if (error) throw error;
    return data;
  } catch (error) {
    console.error("Failed to load marks", recordingId, error);
    return null;
  }
}

/**
 * One recording with its full transcript (all chunks, in order) and its AI
 * conversation, or null when it doesn't exist, isn't the caller's or is in Trash.
 * Only the recording row is waited for, as it decides between the page and the
 * 404; the other two are handed on so that each part of the page shows by itself.
 */
export async function getRecordingDetail(recordingId: string): Promise<RecordingDetail | null> {
  const user = await getCurrentUser();
  if (!user) return null;
  const supabase = await createClient();

  // A failed chunk, mark or conversation read degrades to an empty transcript, no
  // marks or a retry in the chat instead of failing the whole page, so nothing here may reject.
  const failed = (error: unknown) => console.error("Failed to load transcript chunks", recordingId, error);

  const transcript = loadChunks(supabase, recordingId)
    .then(({ data, error }) => {
      if (error) failed(error);
      return transcriptParagraphs(data ?? []);
    })
    .catch((error: unknown) => {
      failed(error);
      return [];
    });

  const marks = readMarks(supabase, recordingId).then((read) => read ?? []);

  const messages = loadConversation(supabase, recordingId, user.id);

  const recording = await supabase
    .from("recordings")
    .select("id, title, created_at, duration, language")
    .eq("id", recordingId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .maybeSingle();

  if (recording.error) throw new Error(`Failed to load recording: ${recording.error.message}`);
  if (!recording.data) return null;

  const rec = recording.data;
  return {
    recording: {
      id: rec.id,
      title: rec.title,
      createdAt: rec.created_at,
      duration: formatDuration(rec.duration ?? 0),
      seconds: rec.duration ?? 0,
      language: languageBadge(rec.language),
    },
    transcript,
    marks,
    messages,
  };
}

export interface RecordingTranscript {
  title: string;
  paragraphs: TranscriptParagraph[];
  /** Marked moments in seconds, earliest first; none when they can't be read. */
  marks: number[];
}

/**
 * The title, transcript and marks of one of the user's recordings, or null when it
 * doesn't exist, isn't theirs or is in Trash. Throws when the title or
 * transcript can't be read, so that a failure doesn't pass for an empty transcript.
 */
export async function loadTranscript(supabase: Supabase, recordingId: string, userId: string): Promise<RecordingTranscript | null> {
  const [recording, chunks, marks] = await Promise.all([
    supabase.from("recordings").select("title").eq("id", recordingId).eq("user_id", userId).is("deleted_at", null).maybeSingle(),
    loadChunks(supabase, recordingId),
    readMarks(supabase, recordingId),
  ]);
  if (recording.error) throw new Error(`Failed to load recording: ${recording.error.message}`);
  if (!recording.data) return null;
  if (chunks.error) throw new Error(`Failed to load transcript chunks: ${chunks.error.message}`);
  return { title: recording.data.title, paragraphs: transcriptParagraphs(chunks.data ?? []), marks: marks ?? [] };
}

export interface AiContext {
  /** The transcript with inappropriate words removed ("" when nothing is left). */
  transcript: string;
  /** The same with each paragraph's time before it, or null when no such copy is stored. */
  timedTranscript: string | null;
  /** The cached summary, if one was generated. */
  summary: string | null;
  /** Marked moments in seconds, earliest first, or null when they can't be read: the question is answered without them. */
  marks: number[] | null;
  /** The stored conversation. */
  messages: ChatMessage[];
}

/**
 * What the AI route needs, or null when the recording doesn't exist, isn't the
 * caller's or is in Trash. Reads one row of filtered transcript (public.recording_ai,
 * filled when the recording was saved), not every chunk. Recordings without
 * that row (still recording, or too long to filter at save time) fall back to
 * filtering the chunks now. Throws when any of it but the marks can't be read: an answer that
 * ignores the conversation so far would be wrong without saying so.
 */
export async function getAiContext(recordingId: string): Promise<AiContext | null> {
  const user = await getCurrentUser();
  if (!user) return null;
  const supabase = await createClient();

  const [recording, cache, marks, messages] = await Promise.all([
    supabase.from("recordings").select("id").eq("id", recordingId).eq("user_id", user.id).is("deleted_at", null).maybeSingle(),
    supabase.from("recording_ai").select("timed_transcript, summary").eq("recording_id", recordingId).maybeSingle(),
    readMarks(supabase, recordingId),
    loadConversation(supabase, recordingId, user.id),
  ]);

  if (recording.error) throw new Error(`Failed to load recording: ${recording.error.message}`);
  if (!recording.data) return null;
  if (cache.error) throw new Error(`Failed to load the AI cache: ${cache.error.message}`);
  if (messages === null) throw new Error("Failed to load the AI conversation");

  const timedTranscript = cache.data?.timed_transcript;
  if (timedTranscript != null) {
    return { transcript: withoutTimes(timedTranscript), timedTranscript, summary: cache.data!.summary, marks, messages };
  }

  const filtered = await filterChunks(supabase, recordingId);
  return { transcript: filtered ?? NO_TRANSCRIPT, timedTranscript: null, summary: null, marks, messages };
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
