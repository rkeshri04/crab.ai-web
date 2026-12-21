"use client";

import { useState } from "react";
import { AccountSettings } from "@/components/settings/AccountSettings";
import type { SaveState } from "@/components/settings/SaveStatus";
import { useUserData } from "@/context/UserDataContext";
import { UNREACHABLE } from "@/hooks/use-submit";
import { useAuth } from "@/hooks/useAuth";
import { setDisplayName } from "@/server/actions/profile";
import { PasswordSection } from "./PasswordSection";

export function AccountSection() {
  const { user } = useAuth();
  const { profile, setFullName } = useUserData();
  const [save, setSave] = useState<SaveState>({ status: "idle" });
  // What has been typed and not saved yet; null shows the name in use.
  const [draft, setDraft] = useState<string | null>(null);
  const current = profile?.displayName ?? "";

  const edit = (name: string) => {
    setDraft(name);
    if (save.status !== "saving") setSave({ status: "idle" });
  };

  const saveName = async () => {
    if (save.status === "saving") return;
    const typed = draft ?? current;
    // Nothing to write. Writing it anyway would pin a name that came from sign-in.
    if (typed.trim() === current) {
      setDraft(null);
      setSave({ status: "saved" });
      return;
    }
    setSave({ status: "saving" });

    let result: Awaited<ReturnType<typeof setDisplayName>>;
    try {
      result = await setDisplayName({ name: typed });
    } catch (err) {
      console.error("Failed to save the display name", err);
      result = { error: UNREACHABLE };
    }
    // A failed name stays in the field, to try again.
    if (result.error !== undefined) {
      setSave({ status: "failed", error: result.error });
      return;
    }
    setFullName(result.data.fullName);
    // Keeps anything typed while the save was on its way.
    setDraft((latest) => (latest === typed ? null : latest));
    setSave({ status: "saved" });
  };

  return (
    <AccountSettings
      name={draft ?? current}
      email={user?.email ?? ""}
      save={save}
      onNameChange={edit}
      onSaveName={saveName}
      passwordRow={<PasswordSection />}
    />
  );
}
