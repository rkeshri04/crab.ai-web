import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { safeNextPath } from "@/lib/safe-redirect";
import { createClient } from "@/lib/supabase/server";

const EMAIL_OTP_TYPES: readonly EmailOtpType[] = ["email", "signup", "invite", "magiclink", "email_change"];

/**
 * Email confirmation link target. With the template in
 * supabase/templates/confirmation.html the link carries `token_hash`, which
 * works in any browser (e.g. the email opened on a phone). With Supabase's
 * default template the link arrives with a PKCE `code` instead, which only
 * works in the browser that signed up; both are handled.
 *
 * The password reset email (supabase/templates/recovery.html) lands here too.
 * Its token is not verified here, which would sign the browser in: it is passed
 * on to /reset-password, and spent only when a new password is submitted. A link
 * that doesn't work leads to a page that says so.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const code = searchParams.get("code");
  const next = safeNextPath(searchParams.get("next"));

  if (tokenHash && searchParams.get("type") === "recovery") {
    const url = new URL("/reset-password", origin);
    url.searchParams.set("token_hash", tokenHash);
    return NextResponse.redirect(url);
  }

  const supabase = await createClient();
  let ok = false;
  if (tokenHash && type && EMAIL_OTP_TYPES.includes(type)) {
    ok = !(await supabase.auth.verifyOtp({ type, token_hash: tokenHash })).error;
  } else if (code) {
    ok = !(await supabase.auth.exchangeCodeForSession(code)).error;
  }
  return NextResponse.redirect(new URL(ok ? next : "/auth/link-error", origin));
}
