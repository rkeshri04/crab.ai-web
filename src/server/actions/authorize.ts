import "server-only";
import type { z } from "zod";
import { getCurrentUser } from "@/server/auth";
import { SIGNED_OUT } from "./result";

/**
 * The checks an action starts with: a signed-in user, then valid input. Kept out
 * of the "use server" files, where exporting it would make it an endpoint.
 */
export async function authorize<S extends z.ZodType>(schema: S, input: unknown) {
  const user = await getCurrentUser();
  if (!user) return { error: SIGNED_OUT };

  const parsed = schema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid request." };
  return { user, input: parsed.data };
}
