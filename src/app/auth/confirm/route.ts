import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { createDetachedClient } from "@/lib/supabase/server";

/** The confirmation template sends "email"; "signup" is Supabase's other name for it. */
const CONFIRMATION_TYPES: readonly EmailOtpType[] = ["email", "signup"];

/**
 * Email confirmation link target. It confirms the address and never signs the
 * browser in: anyone can send someone else a link for their own account, and
 * that must not put the reader inside it. The user signs in afterwards.
 *
 * With the template in supabase/templates/confirmation.html the link carries
 * `token_hash`. Verifying it makes Supabase open a session, which is ended at
 * once. With Supabase's default template the link arrives with a PKCE `code`
 * instead: Supabase has already confirmed the address by then, and the code is
 * left unused.
 *
 * The password reset email (supabase/templates/recovery.html) lands here too.
 * Its token is not verified here: it is passed on to /reset-password, and spent
 * only when a new password is submitted. A link that doesn't work leads to a
 * page that says so.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;

  if (tokenHash && searchParams.get("type") === "recovery") {
    const url = new URL("/reset-password", origin);
    url.searchParams.set("token_hash", tokenHash);
    return NextResponse.redirect(url);
  }

  let ok = false;
  if (tokenHash && type && CONFIRMATION_TYPES.includes(type)) {
    const supabase = createDetachedClient();
    ok = !(await supabase.auth.verifyOtp({ type, token_hash: tokenHash })).error;
    // "local" ends only the session just opened, not the user's other devices.
    if (ok) await supabase.auth.signOut({ scope: "local" });
  } else if (searchParams.get("code")) {
    ok = true;
  }
  return NextResponse.redirect(new URL(ok ? "/?confirmed" : "/auth/link-error", origin));
}
