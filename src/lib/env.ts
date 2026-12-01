import { z } from "zod";

/**
 * Environment variables that are safe to expose to the browser, validated on
 * first import. Next.js inlines NEXT_PUBLIC_* values at build time, so each
 * variable must be referenced by its full literal name below.
 *
 * Server-only variables (the AI worker secret) go in a separate module that
 * starts with `import "server-only"`.
 */

/** True if `key` would bypass Row Level Security: an `sb_secret_` key or a service_role JWT. */
function isPrivilegedKey(key: string): boolean {
  if (key.startsWith("sb_secret_")) return true;
  const parts = key.split(".");
  if (parts.length !== 3) return false;
  try {
    const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
    return payload?.role === "service_role";
  } catch {
    return false;
  }
}

const publicEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z
    .string()
    .min(1)
    .refine((k) => !isPrivilegedKey(k), {
      message: "This is a SECRET key (it bypasses RLS). Use the publishable key (sb_publishable_...) instead.",
    }),
  // Cloudflare Turnstile (invisible CAPTCHA on sign-in/sign-up). Optional: when
  // unset, no widget loads. Must be set together with CAPTCHA protection in
  // Supabase (Auth → Bot and Abuse Protection), which holds the secret key and
  // verifies the token; this app never sees the Turnstile secret.
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: z
    .string()
    .optional()
    .transform((k) => (k ? k : undefined)),
});

export const publicEnv = publicEnvSchema.parse({
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
});
