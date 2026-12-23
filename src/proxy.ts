import { NextResponse, type NextRequest } from "next/server";
import { buildCsp } from "@/lib/csp";
import { publicEnv } from "@/lib/env";
import { updateSession } from "@/lib/supabase/proxy";

/** Pages a logged-out visitor can't open; they're sent to "/" (the landing page). */
const PROTECTED = [/^\/planner\/?$/, /^\/chat\/?$/, /^\/c\/[^/]+\/?$/, /^\/f\/[^/]+\/?$/, /^\/r\/[^/]+\/?$/, /^\/recording\/?$/, /^\/trash\/?$/, /^\/settings\/?$/];

/**
 * Runs before every page and Server Action request (Next 16 "proxy", formerly middleware):
 *  1. verifies the Supabase session and refreshes it when needed;
 *  2. redirects logged-out visitors away from protected pages;
 *  3. sets a nonce-based Content-Security-Policy.
 *
 * This is a first gate only. Every layout, page, Server Action and Route Handler
 * checks the user again itself (src/server/auth.ts), and RLS protects the data.
 */
export async function proxy(request: NextRequest) {
  const session = await updateSession(request);

  const { pathname } = request.nextUrl;
  if (!session.userId && PROTECTED.some((p) => p.test(pathname))) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    url.search = "";
    return session.applyTo(NextResponse.redirect(url));
  }

  const nonce = btoa(crypto.randomUUID());
  const csp = buildCsp({
    nonce,
    supabaseUrl: publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    isDev: process.env.NODE_ENV === "development",
    isHttps: request.nextUrl.protocol === "https:",
  });

  // Next.js reads the nonce from the request's CSP header while rendering.
  // request.headers already includes any cookies refreshed above.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return session.applyTo(response);
}

export const config = {
  matcher: [
    // Everything except build assets and static files. Prefetch requests are
    // included on purpose: they render Server Components, and only the proxy
    // may refresh the session.
    "/((?!_next/static|_next/image|favicon.ico|robots.txt|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
