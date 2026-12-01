"use client";

import { useEffect, useMemo, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { z } from "zod";
import { AuthContext, type AuthContextType, type AuthUser } from "@/hooks/useAuth";
import { publicEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/client";
import { useTurnstile } from "./turnstile";

// Checked before calling Supabase so obvious mistakes don't spend the per-IP
// auth rate limit. Supabase enforces the real rules (password strength, etc.).
const credentials = z.object({
  email: z.email("Enter a valid email address.").max(254, "Email is too long."),
  // bcrypt only uses the first 72 bytes.
  password: z.string().min(1, "Enter your password.").max(72, "Password must be at most 72 characters."),
});

function validate(email: string, password: string) {
  const parsed = credentials.safeParse({ email: email.trim(), password });
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Invalid email or password.");
  return parsed.data;
}

/**
 * Auth state and actions for the whole app. `user` always comes from the
 * server (verified JWT claims, src/server/auth.ts), so the first render is
 * already signed in or out. After any change (sign-in, sign-out, a sign-out in
 * another tab) the server is asked to re-render, and the new user flows back
 * in here.
 */
export function AuthProvider({ initialUser, children }: { initialUser: AuthUser | null; children: ReactNode }) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const { containerRef: captchaRef, getToken: getCaptchaToken } = useTurnstile(publicEnv.NEXT_PUBLIC_TURNSTILE_SITE_KEY);
  const userId = initialUser?.id ?? null;

  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      // Used only to notice a change; who the user is comes from the server.
      if ((event === "SIGNED_OUT" && userId) || (event === "SIGNED_IN" && session?.user.id !== userId)) {
        router.refresh();
      }
    });
    return () => subscription.unsubscribe();
  }, [supabase, router, userId]);

  const value = useMemo<AuthContextType>(
    () => ({
      user: initialUser,
      loading: false,

      async signInWithGoogle() {
        await supabase.auth.signInWithOAuth({
          provider: "google",
          options: { redirectTo: `${window.location.origin}/auth/callback` },
        });
      },

      async signInWithEmail(email, password) {
        const input = validate(email, password);
        const captchaToken = await getCaptchaToken();
        const { error } = await supabase.auth.signInWithPassword({ ...input, options: { captchaToken } });
        if (error) throw new Error(error.message);
        router.refresh();
      },

      async signUpWithEmail(email, password) {
        const input = validate(email, password);
        const captchaToken = await getCaptchaToken();
        const { error } = await supabase.auth.signUp({
          ...input,
          options: { captchaToken, emailRedirectTo: `${window.location.origin}/auth/confirm` },
        });
        if (error) throw new Error(error.message);
      },

      async signOut() {
        await supabase.auth.signOut();
        router.replace("/");
        router.refresh();
      },
    }),
    [initialUser, supabase, router, getCaptchaToken],
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
      {/* Turnstile challenge, shown only if Cloudflare needs an interaction. Fixed, so it never shifts the layout. */}
      <div ref={captchaRef} className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2" />
    </AuthContext.Provider>
  );
}
