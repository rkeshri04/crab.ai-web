import "server-only";

/**
 * What every Server Action returns. Failures are returned, not thrown: Next.js
 * replaces thrown error messages with a generic one in production, and an
 * expected failure (bad input, signed out) isn't an exception.
 */
export type ActionResult<T> = { data: T; error?: undefined } | { data?: undefined; error: string };

export const SIGNED_OUT = "You're signed out. Sign in and try again.";
