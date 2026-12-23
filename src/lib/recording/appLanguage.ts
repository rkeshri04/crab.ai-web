// The languages the iOS app's speech plugin can transcribe, and downloading them.

import type { SpeechPlugin } from "@nextshell/speech/web";
import type { PluginHandle } from "@nextshell/web";
import { speechLocale, type LiveLanguage } from "./speechApi";

export interface AppLocale {
  locale: string;
  needsDownload: boolean;
}

/** Find the locale to transcribe a language in: one already on the phone, else one to download. Null if there is neither. */
export async function appLocale(speech: PluginHandle<SpeechPlugin>, language: LiveLanguage): Promise<AppLocale | null> {
  let downloadable: AppLocale | null = null;
  for (const locale of new Set([speechLocale(language, navigator.languages), speechLocale(language, [])])) {
    const { isSupported, needsDownload } = await speech.call("isSupported", { language: locale });
    if (!isSupported) continue;
    if (!needsDownload) return { locale, needsDownload };
    downloadable ??= { locale, needsDownload };
  }
  return downloadable;
}

/** Whether the app can transcribe a language right away. Without the plugin, or if it fails, it can't. */
export async function canAppTranscribe(speech: PluginHandle<SpeechPlugin> | null, language: LiveLanguage): Promise<boolean> {
  try {
    const found = speech && (await appLocale(speech, language));
    return Boolean(found && !found.needsDownload);
  } catch (error) {
    console.warn("Couldn't ask the app about speech.", error);
    return false;
  }
}

/** Downloads a language and resolves once it can be used. `onProgress` gets 0 to 1. */
export function downloadAppLanguage(speech: PluginHandle<SpeechPlugin>, locale: string, onProgress?: (progress: number) => void): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const finish = (settle: () => void) => {
      stop();
      document.removeEventListener("visibilitychange", onShown);
      settle();
    };
    const stop = speech.on("download", ({ language, progress, error }) => {
      if (language !== locale) return;
      if (error) finish(() => reject(new Error(error)));
      else if (progress >= 1) finish(resolve);
      else onProgress?.(progress);
    });
    // A page in the background gets no progress, so it may have missed the end.
    const onShown = () => {
      if (document.visibilityState === "hidden") return;
      speech.call("isSupported", { language: locale }).then(
        ({ needsDownload }) => !needsDownload && finish(resolve),
        (error: unknown) => console.warn("Couldn't check the download.", error),
      );
    };
    document.addEventListener("visibilitychange", onShown);
    speech.call("download", { language: locale }).catch((error: unknown) => finish(() => reject(error)));
  });
}
