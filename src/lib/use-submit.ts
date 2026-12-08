import { useState } from "react";

export const UNREACHABLE = "Couldn't reach the server. Check your connection.";

/**
 * The state of a dialog's submit button: one run at a time, and the error to
 * show in the dialog. A task resolves with that error, or null when it worked;
 * one that throws (the server couldn't be reached) gets a message of its own.
 */
export function useSubmit() {
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  /** Resolves true when the task worked, so the dialog can close. */
  const submit = async (task: () => Promise<string | null>) => {
    if (isSubmitting) return false;
    setIsSubmitting(true);
    setError(null);
    try {
      const failure = await task();
      setError(failure);
      return failure === null;
    } catch (err) {
      console.error("Failed to submit:", err);
      setError(UNREACHABLE);
      return false;
    } finally {
      setIsSubmitting(false);
    }
  };

  return { error, isSubmitting, submit, clearError: () => setError(null) };
}
