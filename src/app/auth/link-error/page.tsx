import type { Metadata } from "next";
import Link from "next/link";
import { AuthCard } from "@/components/auth/AuthCard";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Link didn't work" };

/** Where /auth/confirm sends an email link it couldn't accept, signed in or not. */
export default function LinkErrorPage() {
  return (
    <AuthCard
      title="That link didn't work"
      description="It may have expired, been used already, or been opened in another browser than the one that asked for it. To set a new password, ask for another link with Forgot password?"
    >
      <Button asChild className="w-full">
        <Link href="/">Continue to Crab.ai</Link>
      </Button>
    </AuthCard>
  );
}
