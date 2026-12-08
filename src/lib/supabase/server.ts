import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import type { Database } from "@/lib/supabase/database.types";
import { publicEnv } from "@/lib/env";

/**
 * Supabase client for Server Components, Server Actions and Route Handlers.
 * Create a new one per request (never share it across requests). Every query
 * runs as the signed-in user, so Row Level Security applies.
 *
 * Identify the user with `supabase.auth.getClaims()` (verifies the JWT), never
 * with `getSession()` (reads the cookie without verifying it).
 */
export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient<Database>(publicEnv.NEXT_PUBLIC_SUPABASE_URL, publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) cookieStore.set(name, value, options);
        } catch {
          // Server Components can't set cookies. That's fine: src/proxy.ts has
          // already refreshed the session for this request, and only the proxy
          // should refresh (two refreshers can burn the single-use refresh token).
        }
      },
    },
  });
}

/**
 * A client that can't reach the browser's cookies, for confirming an email:
 * following that link must neither sign the browser in nor touch the session it
 * already has.
 */
export function createDetachedClient() {
  return createSupabaseClient<Database>(publicEnv.NEXT_PUBLIC_SUPABASE_URL, publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
