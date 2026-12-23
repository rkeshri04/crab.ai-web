import { useState } from "react";
import { declineDownload, downloadLanguagePack, downloadToOffer } from "./onDeviceSpeech";
import type { LiveLanguage } from "./speechApi";

/** Asks, where it applies, about downloading the on-device language pack. */
export function useOfflineSpeechOffer() {
  const [asking, setAsking] = useState<{ language: LiveLanguage; locale: string; answered: () => void } | null>(null);

  const answer = (act: (pack: { language: LiveLanguage; locale: string }) => void) => {
    if (!asking) return;
    act(asking); // first, while still inside the click
    setAsking(null);
    asking.answered();
  };

  return {
    /** Resolves once there is nothing to ask, or the user has answered. */
    async offer(language: LiveLanguage) {
      const locale = await downloadToOffer(language);
      if (!locale) return;
      await new Promise<void>((answered) => setAsking({ language, locale, answered }));
    },
    dialog: {
      language: asking?.language ?? null,
      onDownload: () => answer(({ locale }) => downloadLanguagePack(locale)),
      onDecline: () => answer(({ language }) => declineDownload(language)),
    },
  };
}
