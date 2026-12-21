"use client";

import { useRef, useState } from "react";
import { RecordingSettings } from "@/components/settings/RecordingSettings";
import type { SaveState } from "@/components/settings/SaveStatus";
import { useUserData } from "@/context/UserDataContext";
import { UNREACHABLE } from "@/hooks/use-submit";
import { DEFAULT_LANGUAGE } from "@/lib/utils";
import { setDefaultLanguage } from "@/server/actions/profile";

export function RecordingSection() {
  const { profile, setDefaultLanguage: keepDefaultLanguage } = useUserData();
  const [save, setSave] = useState<SaveState>({ status: "idle" });
  // The choice on its way to the account, shown until the answer is in.
  const [chosen, setChosen] = useState<string | null>(null);
  const latest = useRef(0);

  const choose = async (language: string) => {
    const attempt = ++latest.current;
    setChosen(language);
    setSave({ status: "saving" });

    let error: string | undefined;
    try {
      error = (await setDefaultLanguage({ language })).error;
    } catch (err) {
      console.error("Failed to save the default language", err);
      error = UNREACHABLE;
    }
    // Kept even if a newer choice is waiting: that one may still fail. Server
    // Actions run one at a time, so saves are answered in the order made.
    if (error === undefined) keepDefaultLanguage(language);

    if (attempt !== latest.current) return;
    setChosen(null);
    setSave(error === undefined ? { status: "saved" } : { status: "failed", error });
  };

  return <RecordingSettings language={chosen ?? profile?.defaultLanguage ?? DEFAULT_LANGUAGE} save={save} onLanguageChange={choose} />;
}
