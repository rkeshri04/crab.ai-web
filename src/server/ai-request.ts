import "server-only";
import { NextResponse } from "next/server";
import type { z } from "zod";
import type { AiChatError } from "@/lib/validation";
import { getCurrentUser } from "./auth";

/** What the AI routes share: the checks on a request and the shape of the replies. */

const MAX_BODY_BYTES = 16 * 1024;

export const STREAM_HEADERS = {
  "Content-Type": "text/plain; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

export function errorReply(error: string, status: number) {
  return NextResponse.json<AiChatError>({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * The signed-in user and the validated JSON body of a POST from this app, or the
 * response that refuses it.
 */
export async function readAiRequest<S extends z.ZodType>(request: Request, schema: S) {
  // CSRF defense in depth: the session cookie is SameSite=Lax and the JSON
  // content type forces a CORS preflight, but also require a same-origin caller.
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) {
    return { refusal: errorReply("Forbidden", 403) };
  }
  if (!(request.headers.get("Content-Type") ?? "").toLowerCase().startsWith("application/json")) {
    return { refusal: errorReply("Content-Type must be application/json.", 415) };
  }

  const user = await getCurrentUser();
  if (!user) return { refusal: errorReply("User not authenticated", 401) };

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return { refusal: errorReply("Request too large.", 413) };
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { refusal: errorReply("Invalid request.", 400) };
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) return { refusal: errorReply(parsed.error.issues[0]?.message ?? "Invalid request.", 400) };
  return { user, input: parsed.data };
}
