"use client";

import { useRef, useState } from "react";
import { ChangePasswordDialog, type PasswordChange } from "@/components/settings/ChangePasswordDialog";
import { PasswordSettings } from "@/components/settings/PasswordSettings";
import { UNREACHABLE } from "@/hooks/use-submit";
import { useAuth } from "@/hooks/useAuth";
import { describePasswordChanged, hasPassword } from "@/lib/passwords";

const NOTHING = { progress: "", error: "" };

export function PasswordSection() {
  const { user, changePassword, requestPasswordReset } = useAuth();
  const email = user?.email ?? "";
  const [status, setStatus] = useState(NOTHING);
  // `attempt` starts each opening with empty fields.
  const [dialog, setDialog] = useState({ open: false, attempt: 0 });
  const changeButton = useRef<HTMLButtonElement>(null);
  const sending = useRef(false);

  const open = () => {
    setStatus(NOTHING);
    setDialog(({ attempt }) => ({ open: true, attempt: attempt + 1 }));
  };

  const change = async (input: PasswordChange) => {
    try {
      setStatus({ progress: describePasswordChanged(await changePassword(input)), error: "" });
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : UNREACHABLE;
    }
  };

  // This is the user's own address, so the reason a link couldn't be sent is shown as it is.
  const sendLink = async () => {
    if (sending.current) return;
    sending.current = true;
    setStatus({ progress: "Sending…", error: "" });
    try {
      await requestPasswordReset(email);
      setStatus({ progress: `We've sent a link to set a new password to ${email}.`, error: "" });
    } catch (err) {
      setStatus({ progress: "", error: err instanceof Error ? err.message : UNREACHABLE });
    } finally {
      sending.current = false;
    }
  };

  return (
    <>
      <PasswordSettings
        hasPassword={hasPassword(user?.app_metadata)}
        status={status}
        changeButtonRef={changeButton}
        onChange={open}
        onForgot={sendLink}
      />
      <ChangePasswordDialog
        key={dialog.attempt}
        control={{
          open: dialog.open,
          onClose: () => setDialog((current) => ({ ...current, open: false })),
          onCloseAutoFocus: (event) => {
            event.preventDefault();
            changeButton.current?.focus();
          },
        }}
        email={email}
        onChange={change}
      />
    </>
  );
}
