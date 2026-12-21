import { useId, useState, type FormEvent } from "react";
import { NewPasswordFields, type NewPassword } from "@/components/auth/PasswordFields";
import { Button } from "@/components/ui/button";
import { useSubmit } from "@/hooks/use-submit";

interface ResetPasswordFormProps {
  /** Saves the new password. Resolves with the error to show, or null. */
  onSubmit: (value: NewPassword) => Promise<string | null>;
}

export function ResetPasswordForm({ onSubmit }: ResetPasswordFormProps) {
  const [value, setValue] = useState<NewPassword>({ password: "", repeat: "" });
  const { error, isSubmitting, submit } = useSubmit();
  const errorId = useId();

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void submit(() => onSubmit(value));
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <NewPasswordFields value={value} onChange={setValue} errorId={error === null ? undefined : errorId} />
      {error !== null && (
        <p id={errorId} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" className="w-full" busy={isSubmitting} busyLabel="Saving…">
        Set new password
      </Button>
    </form>
  );
}
