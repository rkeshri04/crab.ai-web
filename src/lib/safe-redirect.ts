/**
 * Returns `next` only if it's a same-site path ("/r/123"), else "/". Stops the
 * auth callbacks from being used as open redirects ("//evil.com", "/\evil.com",
 * "https://evil.com", control characters).
 */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  if (/[\u0000-\u001f\\]/.test(next)) return "/";
  try {
    // Resolve against a throwaway origin; anything that escapes it is rejected.
    const url = new URL(next, "https://placeholder.invalid");
    if (url.origin !== "https://placeholder.invalid") return "/";
    // Checked again after resolving: "/..//evil.com" becomes "//evil.com", which means another host.
    if (url.pathname.startsWith("//")) return "/";
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/";
  }
}
