import { useEffect, useState } from "react";
import { toPlanUsage, type PlanUsage } from "@/lib/limits";
import { createClient } from "@/lib/supabase/client";

const FAILED = "Failed to load your plan and usage";

/** The caller's plan and what is used of it, read from the browser each time its user mounts. */
export function usePlanUsage(): { data: PlanUsage | null; error: string | null } {
  const [result, setResult] = useState<{ data: PlanUsage | null; error: string | null }>({ data: null, error: null });

  useEffect(() => {
    let stale = false;
    void createClient()
      .rpc("get_my_limits")
      .then(({ data, error }) => {
        if (stale) return;
        const usage = error ? null : toPlanUsage(data);
        if (!usage) console.error("get_my_limits failed", error ?? "unexpected shape");
        setResult({ data: usage, error: usage ? null : FAILED });
      });
    return () => {
      stale = true;
    };
  }, []);

  return result;
}
