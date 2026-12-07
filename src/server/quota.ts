import "server-only";
import { quotaMessage } from "@/lib/limits";
import { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * Counts one AI request against the caller's plan, before the model is asked:
 * a request that then fails still counts. Resolves with null when it may go
 * ahead, otherwise with what to tell the user (status 429 for a used-up limit).
 * Anything unexpected refuses too, so a failing count never means free use.
 */
export async function consumeQuota(supabase: Supabase, metric: "recording_answers" | "summaries") {
  const { error } = await supabase.rpc("consume_quota", { p_metric: metric });
  if (!error) return null;
  const limit = quotaMessage(metric, error);
  if (limit) return { error: limit, status: 429 };
  console.error("consume_quota failed", metric, error);
  return { error: "Couldn't reach the AI assistant. Try again.", status: 500 };
}
