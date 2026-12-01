import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@/lib/supabase/database.types";
import { publicEnv } from "@/lib/env";

/**
 * Supabase client for Client Components. The session lives in cookies (not
 * localStorage), so the server sees the same session and verifies it on every
 * request. Uses the PKCE flow. `createBrowserClient` returns one shared
 * instance per browser tab.
 *
 * Email sign-in runs here rather than in a Server Action on purpose: Supabase
 * rate-limits sign-ins per caller IP, and from the server every user would
 * share the server's IP (forwarding the real IP requires a secret key, which
 * this app never holds).
 */
export function createClient() {
  return createBrowserClient<Database>(publicEnv.NEXT_PUBLIC_SUPABASE_URL, publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
}
