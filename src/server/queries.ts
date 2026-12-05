import "server-only";
import { dashboardDataSchema, formatDuration, languageBadge, NO_TRANSCRIPT, type DashboardData } from "@/lib/dashboard";
import { createClient } from "@/lib/supabase/server";
import { joinTranscript } from "@/lib/transcript";
import { parseChatMessages, type ChatMessage } from "@/lib/validation";
import { getCurrentUser } from "./auth";
import { loadChunks } from "./chunks";

/**
 * Server-side reads. Every query runs as the signed-in user, so Row Level
 * Security limits it to their own rows; the explicit user filters are a second
 * layer, not the only one.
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

/** The folder's id as stored, or null when it doesn't exist or isn't the caller's. */
export async function findFolderId(folderId: string): Promise<string | null> {
  const user = await getCurrentUser();
  if (!user) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.from("folders").select("id").eq("id", folderId).eq("user_id", user.id).maybeSingle();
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
 * conversation, or null when it doesn't exist or isn't the caller's.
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
 * What the AI route needs, or null when the recording doesn't exist or isn't
 * the caller's. Reads one row of filtered transcript (public.recording_ai,
 * filled when the recording was saved), not every chunk. Recordings without
 * that row (still recording, or too long to filter at save time) fall back to
 * filtering the chunks now.
 */
export async function getAiContext(recordingId: string): Promise<AiContext | null> {
  const user = await getCurrentUser();
  if (!user) return null;
  const supabase = await createClient();

  const [recording, cache, conversation] = await Promise.all([
    supabase.from("recordings").select("id").eq("id", recordingId).eq("user_id", user.id).maybeSingle(),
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
