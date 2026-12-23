"use client";

import { Link } from "@nextshell/web";
import { useState } from "react";
import { AuthCard } from "@/components/auth/AuthCard";
import type { NewPassword } from "@/components/auth/PasswordFields";
import { ResetPasswordForm } from "@/components/auth/ResetPasswordForm";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { describePasswordReset } from "@/lib/passwords";

export function ResetPasswordScreen({ tokenHash }: { tokenHash: string }) {
  const { startPasswordReset } = useAuth();
  // Kept for the life of the page: it remembers that the token has been spent.
  const [reset] = useState(() => startPasswordReset(tokenHash));
  const [done, setDone] = useState<string | null>(null);

  const save = async (value: NewPassword) => {
    try {
      setDone(describePasswordReset(await reset(value)));
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : "Something went wrong.";
    }
  };

  return (
    <AuthCard title="Set a new password" description="Choose a new password, then sign in with it.">
      {/* In the page from the start, or screen readers can miss what appears in it. */}
      <p role="status" className={done === null ? "sr-only" : "text-center text-sm text-foreground"}>
        {done}
      </p>
      {done === null ? (
        <ResetPasswordForm onSubmit={save} />
      ) : (
        <Button asChild className="w-full">
          {/* The form that had the focus is gone. */}
          <Link href="/" autoFocus>
            Go to sign in
          </Link>
        </Button>
      )}
    </AuthCard>
  );
}
