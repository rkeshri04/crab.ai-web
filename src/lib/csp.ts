/** The constant inline script of nextshell's <NativeScript>, which takes no nonce. A test keeps it in step with the package. */
export const NATIVE_SCRIPT_HASH = "sha256-EtLAdEjhTbV0f6CNR1CsvWYQGCkGsCG4A5WhRFvS0ak=";

/**
 * The Content-Security-Policy for every page.
 * A new nonce is generated per request in src/proxy.ts; Next.js reads it from
 * this header and attaches it to its own scripts.
 */
export function buildCsp({ nonce, supabaseUrl, isDev, isHttps }: { nonce: string; supabaseUrl: string; isDev: boolean; isHttps: boolean }) {
  const supabase = new URL(supabaseUrl);
  const supabaseWs = `${supabase.protocol === "https:" ? "wss:" : "ws:"}//${supabase.host}`;
  const turnstile = "https://challenges.cloudflare.com";

  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    // 'strict-dynamic': scripts loaded by nonce'd scripts (Turnstile's loader)
    // are trusted; the host entries are a fallback for older browsers only.
    // React needs 'unsafe-eval' in development only, for its debugging tools.
    "script-src": ["'self'", `'nonce-${nonce}'`, `'${NATIVE_SCRIPT_HASH}'`, "'strict-dynamic'", turnstile, ...(isDev ? ["'unsafe-eval'"] : [])],
    // Radix positions popovers with inline style attributes, so inline styles
    // must be allowed. (A nonce here would make browsers ignore 'unsafe-inline'.)
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:", "https://*.googleusercontent.com"],
    "font-src": ["'self'"],
    "connect-src": ["'self'", supabase.origin, supabaseWs],
    "frame-src": [turnstile],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
    // Over plain HTTP (a phone testing against this computer) there is no HTTPS to upgrade to.
    ...(isDev || !isHttps ? {} : { "upgrade-insecure-requests": [] }),
  };

  return Object.entries(directives)
    .map(([name, values]) => [name, ...values].join(" "))
    .join("; ");
}
