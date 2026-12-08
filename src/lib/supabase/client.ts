import { createBrowserClient } from "@supabase/ssr";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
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

/**
 * A client for resetting a password, whose session is never stored: following a
 * reset link must not sign the browser in. It also asks for the link without
 * PKCE, so a link that goes through Supabase's own page (its default email
 * template) can't be turned into a sign-in by the client above either.
 */
export function createDetachedClient() {
  return createSupabaseClient<Database>(publicEnv.NEXT_PUBLIC_SUPABASE_URL, publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      flowType: "implicit",
      storageKey: "password-reset",
    },
  });
}
