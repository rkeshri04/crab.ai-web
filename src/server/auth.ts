import "server-only";
import { cache } from "react";
import type { AuthUser } from "@/hooks/useAuth";
import { createClient } from "@/lib/supabase/server";

/**
 * The signed-in user for this request, from the verified JWT (`getClaims()`
 * checks the signature against the project's JWKS), or null. Cached per
 * request, so layouts and pages can all call it for one verification.
 *
 * Every Server Component, Server Action and Route Handler that needs the user
 * calls this. Never use `getSession()` on the server: it doesn't verify.
 */
export const getCurrentUser = cache(async (): Promise<AuthUser | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data || typeof data.claims.sub !== "string" || data.claims.role !== "authenticated") return null;

  const { claims } = data;
  return {
    id: claims.sub,
    email: typeof claims.email === "string" ? claims.email : undefined,
    user_metadata: (claims.user_metadata as AuthUser["user_metadata"]) ?? {},
    app_metadata: (claims.app_metadata as AuthUser["app_metadata"]) ?? {},
  };
});
