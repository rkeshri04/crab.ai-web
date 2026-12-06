import { useState } from "react";
import { declineDownload, downloadLanguagePack, shouldOfferDownload } from "./onDeviceSpeech";
import type { LiveLanguage } from "./speechApi";

/** Asks, where it applies, about downloading the on-device language pack. */
export function useOfflineSpeechOffer() {
  const [asking, setAsking] = useState<{ language: LiveLanguage; answered: () => void } | null>(null);

  const answer = (act: (language: LiveLanguage) => void) => {
    if (!asking) return;
    act(asking.language); // first, while still inside the click
    setAsking(null);
    asking.answered();
  };

  return {
    /** Resolves once there is nothing to ask, or the user has answered. */
    async offer(language: LiveLanguage) {
      if (!(await shouldOfferDownload(language))) return;
      await new Promise<void>((answered) => setAsking({ language, answered }));
    },
    dialog: {
      language: asking?.language ?? null,
      onDownload: () => answer(downloadLanguagePack),
      onDecline: () => answer(declineDownload),
    },
  };
}
