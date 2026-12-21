import { useId, useState } from "react";
import { NewPasswordFields, PasswordField } from "@/components/auth/PasswordFields";
import { ActionDialog, type DialogControl } from "@/components/folder/ActionDialog";
import { useSubmit } from "@/hooks/use-submit";

export interface PasswordChange {
  current: string;
  password: string;
  repeat: string;
}

interface ChangePasswordDialogProps {
  control: DialogControl;
  email: string;
  /** Changes the password. Resolves with the error to show, or null. */
  onChange: (change: PasswordChange) => Promise<string | null>;
}

export function ChangePasswordDialog({ control, email, onChange }: ChangePasswordDialogProps) {
  const [change, setChange] = useState<PasswordChange>({ current: "", password: "", repeat: "" });
  const form = useSubmit();
  const errorId = useId();
  const describedBy = form.error === null ? undefined : errorId;

  return (
    <ActionDialog
      control={control}
      form={form}
      title="Change password"
      description="Your other devices will be signed out."
      submitLabel="Change password"
      busyLabel="Changing…"
      errorId={errorId}
      onSubmit={() => onChange(change)}
    >
      <PasswordField
        label="Current password"
        autoComplete="current-password"
        aria-describedby={describedBy}
        value={change.current}
        onChange={(current) => setChange({ ...change, current })}
      />
      <NewPasswordFields email={email} value={change} onChange={(next) => setChange({ ...change, ...next })} errorId={describedBy} />
    </ActionDialog>
  );
}
