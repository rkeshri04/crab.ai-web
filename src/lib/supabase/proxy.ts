import { createServerClient } from "@supabase/ssr";
import type { NextRequest, NextResponse } from "next/server";
import type { Database } from "@/lib/supabase/database.types";
import { publicEnv } from "@/lib/env";

type CookieToSet = { name: string; value: string; options: Parameters<NextResponse["cookies"]["set"]>[2] };

/**
 * Verifies the session for this request and refreshes it when the access token
 * is about to expire. Called only from src/proxy.ts, the one place allowed to
 * refresh tokens.
 *
 * Refreshed cookies are written to `request` (so Server Components rendering
 * this request see the new session) and returned in `applyTo`, which copies
 * them, plus Supabase's no-cache headers, onto whichever response the proxy
 * sends. A CDN then never caches a response that carries someone's token.
 */
export async function updateSession(request: NextRequest) {
  const cookiesToSet: CookieToSet[] = [];
  let cacheHeaders: Record<string, string> = {};

  const supabase = createServerClient<Database>(publicEnv.NEXT_PUBLIC_SUPABASE_URL, publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookies, headers) {
        for (const { name, value } of cookies) request.cookies.set(name, value);
        cookiesToSet.push(...cookies);
        cacheHeaders = { ...cacheHeaders, ...headers };
      },
    },
  });

  // Nothing may run between creating the client and this call (Supabase SSR
  // guidance): it verifies the JWT and refreshes the session if needed.
  const { data } = await supabase.auth.getClaims();

  return {
    userId: typeof data?.claims.sub === "string" ? data.claims.sub : null,
    applyTo<T extends NextResponse>(response: T): T {
      for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
      for (const [key, value] of Object.entries(cacheHeaders)) response.headers.set(key, value);
      return response;
    },
  };
}
