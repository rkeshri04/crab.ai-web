import { isAuthError, type SupabaseClient } from "@supabase/supabase-js";
import { UNREACHABLE } from "@/hooks/use-submit";

/*
 * Changing and resetting a password. The Supabase client is passed in, so these
 * can be tested without one.
 */

type Auth = Pick<SupabaseClient["auth"], "signInWithPassword" | "updateUser" | "signOut">;

export interface PasswordChanged {
  /** False when the password changed but the other sessions couldn't be ended. */
  otherDevicesSignedOut: boolean;
}

/** False for an account that only signs in with Google, which has no password to change. */
export function hasPassword(appMetadata: { provider?: string; providers?: string[] } | undefined): boolean {
  const providers = appMetadata?.providers ?? [appMetadata?.provider];
  return providers.includes("email") || !providers.includes("google");
}

/** Sets the signed-in user's password and ends their other sessions. Throws with the reason it couldn't. */
export async function setPassword(auth: Auth, password: string): Promise<PasswordChanged> {
  const { error } = await auth.updateUser({ password });
  if (error) throw new Error(error.message);
  // The password has changed by now, so a failure here must not read as if it hadn't.
  const { error: signOutError } = await auth.signOut({ scope: "others" });
  return { otherDevicesSignedOut: !signOutError };
}

/** setPassword(), once the current password has been proved by signing in with it. */
export async function replacePassword(
  auth: Auth,
  input: { email: string; current: string; password: string; captchaToken?: string },
): Promise<PasswordChanged> {
  const { error } = await auth.signInWithPassword({
    email: input.email,
    password: input.current,
    options: { captchaToken: input.captchaToken },
  });
  if (error) throw new Error(error.code === "invalid_credentials" ? "Your current password is wrong." : error.message);
  return setPassword(auth, input.password);
}

export const GOOGLE_ONLY = "This account signs in with Google, so it has no password to reset. Use Continue with Google.";
const LINK_SPENT = "This link has expired or was already used. Ask for a new one with Forgot password?";

type ResetAuth = Pick<SupabaseClient["auth"], "verifyOtp" | "updateUser" | "signOut">;

/**
 * Setting a new password with the token of a reset email. Returns the function
 * that submits it. The token is only spent there, so opening the link does
 * nothing, and `auth` must be a client that stores no session: the one the token
 * gives exists just long enough to save the password.
 */
export function passwordReset(auth: ResetAuth, tokenHash: string) {
  // A token works once, so a refused password is retried without it.
  let user: { id: string; app_metadata: Parameters<typeof hasPassword>[0] } | null = null;

  return async (password: string): Promise<PasswordChanged & { userId: string }> => {
    if (!user) {
      const { data, error } = await auth.verifyOtp({ type: "recovery", token_hash: tokenHash });
      if (error) throw new Error(error.code === "otp_expired" ? LINK_SPENT : error.message);
      if (!data.user) throw new Error(LINK_SPENT);
      user = data.user;
    }
    // Supabase would add a password to a Google account; the app doesn't offer that.
    if (!hasPassword(user.app_metadata)) {
      await auth.signOut({ scope: "local" });
      throw new Error(GOOGLE_ONLY);
    }
    const { error } = await auth.updateUser({ password });
    if (error) throw new Error(error.message);
    // Every session, this one included: the new password is the way back in.
    const { error: signOutError } = await auth.signOut({ scope: "global" });
    return { userId: user.id, otherDevicesSignedOut: !signOutError };
  };
}

export function describePasswordReset({ otherDevicesSignedOut }: PasswordChanged): string {
  return otherDevicesSignedOut
    ? "Password changed. Sign in with your new password."
    : "Password changed, but your devices couldn't be signed out. Sign in with your new password.";
}

export function describePasswordChanged({ otherDevicesSignedOut }: PasswordChanged): string {
  return otherDevicesSignedOut
    ? "Password changed. Your other devices are signed out."
    : "Password changed, but your other devices couldn't be signed out.";
}

export const RESET_REQUESTED = "If an account exists for that address, we've sent it a link to set a new password.";

/** Refusals Supabase gives before it looks for the account, so showing them gives nothing away. */
const SAME_FOR_EVERY_ADDRESS = ["captcha_failed", "over_request_rate_limit", "validation_failed"];

/**
 * What a signed-out visitor may be told about a reset request that failed, or
 * null to answer as if it had worked. Some failures (the wait between two emails
 * to one address, a mail that couldn't be sent) only happen to a real account.
 */
export function publicResetError(error: unknown): string | null {
  if (!isAuthError(error)) return error instanceof Error ? error.message : UNREACHABLE;
  if (error.name === "AuthRetryableFetchError") return UNREACHABLE;
  return SAME_FOR_EVERY_ADDRESS.includes(error.code ?? "") ? error.message : null;
}
