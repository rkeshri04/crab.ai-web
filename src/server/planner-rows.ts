import "server-only";
import { proposalSource } from "@/lib/planner/match";
import type { ProposingRow } from "@/lib/planner/view";
import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** The lectures that said the dates waiting on these items: their titles, and whether they are in Trash. */
export async function loadProposingLectures(supabase: Supabase, items: readonly { proposed: unknown }[]) {
  const ids = [...new Set(items.flatMap((item) => proposalSource(item.proposed) ?? []))];
  const none: ProposingRow[] = [];
  if (ids.length === 0) return { data: none, error: null };
  const { data, error } = await supabase.from("recordings").select("id, title, deleted_at").in("id", ids);
  return { data: data ?? none, error };
}
