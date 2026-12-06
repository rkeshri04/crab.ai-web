// The browser's on-device speech recognition, the fallback for when its server
// can't be reached. It needs a language pack the browser downloads and keeps; no
// audio leaves the device. Browsers without it are reported as "unavailable".

import { SPEECH_LOCALES, speechRecognitionApi, type LiveLanguage, type OnDeviceAvailability } from "./speechApi";

/** Starting a recording waits for this check, so a browser that never answers mustn't hold it up. */
export const CHECK_TIMEOUT_MS = 1_000;

const declinedKey = (language: LiveLanguage) => `crab-offline-speech-declined:${language}`;
const packFor = (language: LiveLanguage) => ({ langs: [SPEECH_LOCALES[language]], processLocally: true });

export async function onDeviceAvailability(language: LiveLanguage): Promise<OnDeviceAvailability> {
  const api = speechRecognitionApi();
  if (!api?.available || !api.install) return "unavailable";

  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      api.available(packFor(language)),
      new Promise<OnDeviceAvailability>((resolve) => (timeout = setTimeout(resolve, CHECK_TIMEOUT_MS, "unavailable"))),
    ]);
  } catch (error) {
    console.warn("Couldn't check for on-device speech recognition.", error);
    return "unavailable";
  } finally {
    clearTimeout(timeout);
  }
}

/** Whether to ask the user to download the pack: it can be, and they haven't said no on this device. */
export async function shouldOfferDownload(language: LiveLanguage): Promise<boolean> {
  try {
    if (localStorage.getItem(declinedKey(language))) return false;
  } catch {
    // Storage is blocked: asking again is the only cost.
  }
  return (await onDeviceAvailability(language)) === "downloadable";
}

export function declineDownload(language: LiveLanguage): void {
  try {
    localStorage.setItem(declinedKey(language), "yes");
  } catch (error) {
    console.warn("Couldn't remember that the language pack was declined.", error);
  }
}

/**
 * Starts the download and leaves it running. Call it straight from a click: the
 * browser refuses once anything has been awaited. If it fails, the pack stays
 * "downloadable" and the user is asked again next time.
 */
export function downloadLanguagePack(language: LiveLanguage): void {
  speechRecognitionApi()
    ?.install?.(packFor(language))
    .then(
      (installed) => {
        if (!installed) console.warn("The speech language pack wasn't installed.");
      },
      (error: unknown) => console.warn("Couldn't download the speech language pack.", error),
    );
}
