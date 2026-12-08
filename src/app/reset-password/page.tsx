import type { Metadata } from "next";
import type { Route } from "next";
import { redirect } from "next/navigation";
import { ResetPasswordScreen } from "./ResetPasswordScreen";

export const metadata: Metadata = { title: "Set a new password" };

/**
 * "/reset-password": where the reset email leads. Open to everyone, signed in or
 * not: what allows the change is the email's token, never the browser's session.
 */
export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token_hash?: string | string[] }> }) {
  const { token_hash: tokenHash } = await searchParams;
  if (typeof tokenHash !== "string" || !tokenHash) redirect("/auth/link-error" as Route);
  // Keyed, so another link starts over.
  return <ResetPasswordScreen key={tokenHash} tokenHash={tokenHash} />;
}
