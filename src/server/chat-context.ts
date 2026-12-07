import "server-only";
import { assembleChatContext, chatSourcesSchema, chatTextsSchema, planChatContext } from "@/lib/chat-context";
import { buildFolderTree } from "@/lib/folder-tree";
import { passedFrom, plannerSection } from "@/lib/planner/chat";
import { PLANNER_ITEM_COLUMNS, toPlannerItems } from "@/lib/planner/view";
import type { createClient } from "@/lib/supabase/server";
import type { ChatMention } from "@/lib/validation";
import { loadProposingLectures } from "@/server/planner-rows";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** What one API response holds. */
const MAX_PLANNER_ROWS = 1_000;

/**
 * What goes to the model with a question: the only place that chooses it, so
 * that searching for passages can later replace this without touching the rest.
 *
 * Without mentions it covers every recording; with them, the mentioned ones and
 * everything under mentioned folders. Null means the mentions cover no recording
 * (any more): the question never widens to everything. The Planner items follow
 * the same mentions, and `today` (the asker's date) says which are still ahead.
 * Everything is read as the user, and Trash is left out; both database functions
 * filter the text. Throws if a read fails.
 */
export async function buildChatContext(supabase: Supabase, mentions: readonly ChatMention[], today: string) {
  const ids = (type: ChatMention["type"]) => mentions.filter((m) => m.type === type).map((m) => m.id);

  const listed = await supabase.rpc("get_chat_sources", { p_folder_ids: ids("folder"), p_recording_ids: ids("recording") });
  if (listed.error) throw new Error(`get_chat_sources failed: ${listed.error.message}`);
  const sources = chatSourcesSchema.parse(listed.data);
  if (mentions.length > 0 && sources.total === 0) return null;

  const plan = planChatContext(sources);
  const [texts, planner] = await Promise.all([
    readTexts(supabase, plan.included.map((i) => i.request)),
    readPlanner(supabase, mentions, today),
  ]);
  return { ...assembleChatContext(plan, texts), planner };
}

async function readTexts(supabase: Supabase, requests: ReturnType<typeof planChatContext>["included"][number]["request"][]) {
  if (requests.length === 0) return [];
  const read = await supabase.rpc("get_chat_texts", { p_requests: requests });
  if (read.error) throw new Error(`get_chat_texts failed: ${read.error.message}`);
  return chatTextsSchema.parse(read.data);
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
