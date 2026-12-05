import "server-only";
import { assembleChatContext, chatSourcesSchema, chatTextsSchema, planChatContext } from "@/lib/chat-context";
import type { createClient } from "@/lib/supabase/server";
import type { ChatMention } from "@/lib/validation";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * What goes to the model with a question: the only place that chooses it, so
 * that searching for passages can later replace this without touching the rest.
 *
 * Without mentions it covers every recording; with them, the mentioned ones and
 * everything under mentioned folders. Null means the mentions cover no recording
 * (any more): the question never widens to everything. Both database functions
 * run as the user, leave out Trash and filter the text. Throws if one fails.
 */
export async function buildChatContext(supabase: Supabase, mentions: readonly ChatMention[]) {
  const ids = (type: ChatMention["type"]) => mentions.filter((m) => m.type === type).map((m) => m.id);

  const listed = await supabase.rpc("get_chat_sources", { p_folder_ids: ids("folder"), p_recording_ids: ids("recording") });
  if (listed.error) throw new Error(`get_chat_sources failed: ${listed.error.message}`);
  const sources = chatSourcesSchema.parse(listed.data);
  if (mentions.length > 0 && sources.total === 0) return null;

  const plan = planChatContext(sources);
  if (plan.included.length === 0) return assembleChatContext(plan, []);

  const read = await supabase.rpc("get_chat_texts", { p_requests: plan.included.map((i) => i.request) });
  if (read.error) throw new Error(`get_chat_texts failed: ${read.error.message}`);
  return assembleChatContext(plan, chatTextsSchema.parse(read.data));
}
