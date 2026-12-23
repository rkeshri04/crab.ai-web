import { useRef, useState } from "react";
import type { SpeechPlugin } from "@nextshell/speech/web";
import { usePlugin } from "@nextshell/web";
import { appLocale, downloadAppLanguage } from "./appLanguage";
import type { LiveLanguage } from "./speechApi";

/** Asks, in the iOS app, about downloading a language the phone doesn't have yet. */
export function useAppSpeechOffer() {
  const speech = usePlugin<SpeechPlugin>("speech");
  const [asking, setAsking] = useState<{ language: LiveLanguage; locale: string } | null>(null);
  /** From 0 to 1 while downloading. */
  const [progress, setProgress] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const answer = useRef<((ready: boolean) => void) | null>(null);

  const finish = (ready: boolean) => {
    answer.current?.(ready);
    answer.current = null;
    setAsking(null);
    setProgress(null);
    setFailed(false);
  };

  return {
    /** Resolves with whether the app can transcribe the language now, after asking if it needs a download. */
    async prepare(language: LiveLanguage): Promise<boolean> {
      if (!speech) return false;
      try {
        const found = await appLocale(speech, language);
        if (!found?.needsDownload) return found !== null;
        return await new Promise<boolean>((resolve) => {
          answer.current = resolve;
          setAsking({ language, locale: found.locale });
        });
      } catch (error) {
        console.warn("Couldn't ask the app about speech.", error);
        return false;
      }
    },
    dialog: {
      language: asking?.language ?? null,
      progress,
      failed,
      onDownload: async () => {
        if (!speech || !asking) return;
        const wanted = answer.current;
        setFailed(false);
        setProgress(0);
        try {
          await downloadAppLanguage(speech, asking.locale, setProgress);
          // Unless the user went on without it.
          if (wanted === answer.current) finish(true);
        } catch (error) {
          console.warn("Couldn't download the language.", error);
          if (wanted !== answer.current) return;
          setProgress(null);
          setFailed(true);
        }
      },
      onDecline: () => finish(false),
    },
  };
}
