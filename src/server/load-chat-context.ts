import "server-only";
import { assembleChatContext, CHAT_BUDGET, chatSourcesSchema, chatTextsSchema, fitsWhole, planChatContext, type ChatSources } from "@/lib/chat/chat-context";
import { chatMarksText } from "@/lib/chat/chat-marks";
import { blendQueries, rankSources, routingOrder, usedRecordings } from "@/lib/chat/chat-routing";
import { buildFolderTree } from "@/lib/folder-tree";
import { passedFrom, plannerSection } from "@/lib/planner/chat";
import { PLANNER_ITEM_COLUMNS, toPlannerItems } from "@/lib/planner/view";
import { EMBED_DIMENSIONS, vectorLiteral } from "@/lib/recording-index";
import { isLectureRoutingDisabled } from "@/lib/flags";
import type { createClient } from "@/lib/supabase/server";
import type { ChatAnswerContext, ChatMention } from "@/lib/validation";
import { loadMarksByRecording } from "@/server/chunks";
import { loadProposingLectures } from "@/server/planner-rows";
import { askEmbedWorker } from "./ai";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** What one API response holds. */
const MAX_PLANNER_ROWS = 1_000;

/** The worker takes at most this many characters of one text to embed. */
const MAX_QUESTION_CHARS = 4_000;

/**
 * The budget, which only the end-to-end tests lower (`CRAB_CHAT_BUDGET`), so a
 * few short lectures can stand in for a library that doesn't fit. Anything that
 * isn't a positive whole number is ignored.
 */
function chatBudget(): number {
  const lowered = Number(process.env.CRAB_CHAT_BUDGET);
  return Number.isInteger(lowered) && lowered > 0 ? lowered : CHAT_BUDGET;
}

/** What routing needs to know about the conversation. */
export interface RoutingInput {
  userId: string;
  question: string;
  /** The question asked before this one in the chat, answered or not. */
  previousQuestion?: string;
  /** What the previous answer used, from its stored report. */
  previous?: Pick<ChatAnswerContext, "sources"> | null;
}

/**
 * What goes to the model with a question: the only place that chooses it.
 *
 * Without mentions it covers every recording; with them, the mentioned ones and
 * everything under mentioned folders. Null means the mentions cover no recording
 * (any more): the question never widens to everything. The Planner items follow
 * the same mentions, and `today` (the asker's date) says which are still ahead.
 * Everything is read as the user, and Trash is left out; both database functions
 * filter the text. Throws if a read fails, except that of the marks: the model is
 * told that they are missing.
 *
 * With `routing`, a question without mentions whose lectures don't all fit sends
 * the ones nearest the question, whole, instead of the newest. Anything that
 * stops that from working falls back to the newest, so a question never fails
 * for it.
 */
export async function buildChatContext(supabase: Supabase, mentions: readonly ChatMention[], today: string, routing?: RoutingInput) {
  const ids = (type: ChatMention["type"]) => mentions.filter((m) => m.type === type).map((m) => m.id);

  const listed = await supabase.rpc("get_chat_sources", { p_folder_ids: ids("folder"), p_recording_ids: ids("recording") });
  if (listed.error) throw new Error(`get_chat_sources failed: ${listed.error.message}`);
  const sources = chatSourcesSchema.parse(listed.data);
  if (mentions.length > 0 && sources.total === 0) return null;

  const total = chatBudget();
  const routable = isLectureRoutingDisabled(process.env.disable_lecture_routing) ? undefined : routing;
  const order = routable && mentions.length === 0 && !fitsWhole(sources, total) ? await chooseOrder(supabase, sources, total, routable) : null;

  const plan = planChatContext(sources, total, order ?? undefined);
  const [texts, planner, marks] = await Promise.all([
    readTexts(supabase, plan.included.map((i) => i.request)),
    readPlanner(supabase, mentions, today),
    readMarks(supabase, plan.included.flatMap(({ recording, request }) => ("summary" in request ? [] : [recording.id]))),
  ]);
  const assembled = assembleChatContext(plan, texts);
  const { sources: sent, context } = assembled;
  return {
    ...assembled,
    context: order ? { ...context, routed: true } : context,
    marks: chatMarksText({ sources: sent, recordingIds: context.sources, marks, leftOut: context.leftOut }),
    planner,
  };
}

/**
 * The lectures in the order the budget is filled by, or null to use the newest
 * first: when the question can't be embedded, or none of the lectures has an
 * index yet. Logs codes only, since an error can quote the question.
 */
async function chooseOrder(supabase: Supabase, sources: ChatSources, total: number, { userId, question, previousQuestion, previous }: RoutingInput) {
  try {
    const texts = [question, ...(previousQuestion ? [previousQuestion] : [])].map((text) => text.slice(0, MAX_QUESTION_CHARS));
    const embedded = await askEmbedWorker({ userId, texts });
    if ("error" in embedded) {
      console.error("Ranking lectures: embedding failed", embedded.status);
      return null;
    }
    const [current, earlier] = embedded.vectors;
    const query = blendQueries(current, earlier);
    if (query.length !== EMBED_DIMENSIONS) return null;

    const ranking = await supabase.rpc("rank_chat_sources", { p_query: vectorLiteral(query), p_recording_ids: sources.recordings.map((r) => r.id) });
    if (ranking.error) {
      console.error("Ranking lectures: rank_chat_sources failed", ranking.error.code);
      return null;
    }
    const ranked = rankSources(ranking.data);
    if (ranked.length === 0) return null;
    return routingOrder({ recordings: sources.recordings, ranked, previous: usedRecordings(previous ?? null), total });
  } catch (error) {
    console.error("Ranking lectures failed", error instanceof Error ? error.name : "unknown error");
    return null;
  }
}

async function readTexts(supabase: Supabase, requests: ReturnType<typeof planChatContext>["included"][number]["request"][]) {
  if (requests.length === 0) return [];
  const read = await supabase.rpc("get_chat_texts", { p_requests: requests });
  if (read.error) throw new Error(`get_chat_texts failed: ${read.error.message}`);
  return chatTextsSchema.parse(read.data);
}

/** The marks of these recordings, or null when they can't be read. */
async function readMarks(supabase: Supabase, recordingIds: string[]) {
  try {
    const { data, error } = await loadMarksByRecording(supabase, recordingIds);
    if (error) console.error("Reading marks for a chat question failed", error.code);
    return data;
  } catch (error) {
    console.error("Reading marks for a chat question failed", error instanceof Error ? error.name : "unknown error");
    return null;
  }
}

/** A failed read throws rather than telling the model there is nothing due. */
async function readPlanner(supabase: Supabase, mentions: readonly ChatMention[], today: string) {
  const [items, folders] = await Promise.all([
    supabase
      .from("planner_items")
      .select(PLANNER_ITEM_COLUMNS)
      .neq("status", "dismissed")
      // What the section can use, so old items don't crowd out the rows.
      .or(`due_date.gte.${passedFrom(today)},and(due_date.is.null,done_at.is.null)`)
      .order("due_date")
      .limit(MAX_PLANNER_ROWS),
    supabase.from("folders").select("id, name, parent_id, created_at, updated_at").is("deleted_at", null),
  ]);
  // Database errors can quote a title or a sentence of a lecture, so only codes are passed on.
  const failed = items.error ?? folders.error;
  if (failed) throw new Error(`Failed to read the Planner: ${failed.code}`);
  const proposing = await loadProposingLectures(supabase, items.data!);
  if (proposing.error) throw new Error(`Failed to read the Planner: ${proposing.error.code}`);

  const tree = buildFolderTree(folders.data!);
  return plannerSection({ items: toPlannerItems(items.data!, proposing.data), tree, mentions, today });
}
