// The browser's on-device speech recognition, the fallback for when its server
// can't be reached. It needs a language pack the browser downloads and keeps; no
// audio leaves the device. Browsers without it are reported as "unavailable".

import { speechLocale, speechRecognitionApi, type LiveLanguage, type OnDeviceAvailability, type SpeechRecognitionApi } from "./speechApi";

/** Starting a recording waits for this check, so a browser that never answers mustn't hold it up. */
export const CHECK_TIMEOUT_MS = 1_000;

/** A pack already on its way comes before one to download, so the user isn't asked for a second one. */
const BEST_FIRST: OnDeviceAvailability[] = ["available", "downloading", "downloadable", "unavailable"];

export interface LanguagePack {
  /** The region the pack is for, which a recognizer using it must be set to. */
  locale: string;
  availability: OnDeviceAvailability;
}

const declinedKey = (language: LiveLanguage) => `crab-offline-speech-declined:${language}`;
const packFor = (locale: string) => ({ langs: [locale], processLocally: true });

async function availabilityOf(api: SpeechRecognitionApi, locale: string): Promise<OnDeviceAvailability> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      api.available!(packFor(locale)),
      new Promise<OnDeviceAvailability>((resolve) => (timeout = setTimeout(resolve, CHECK_TIMEOUT_MS, "unavailable"))),
    ]);
  } catch (error) {
    console.warn("Couldn't check for on-device speech recognition.", error);
    return "unavailable";
  } finally {
    clearTimeout(timeout);
  }
}

/** Find the best pack for a language: the user's region or the default one, preferring the user's when they are level. */
export async function findLanguagePack(language: LiveLanguage): Promise<LanguagePack> {
  const fallback = speechLocale(language, []);
  const api = speechRecognitionApi();
  if (!api?.available || !api.install) return { locale: fallback, availability: "unavailable" };

  const locales = [...new Set([speechLocale(language, navigator.languages), fallback])];
  const packs = await Promise.all(locales.map(async (locale) => ({ locale, availability: await availabilityOf(api, locale) })));
  // The sort is stable, so the user's region stays ahead of the default.
  return packs.sort((a, b) => BEST_FIRST.indexOf(a.availability) - BEST_FIRST.indexOf(b.availability))[0];
}

/** Find the locale of a pack to ask the user about: one that can be downloaded, unless they have said no on this device. */
export async function downloadToOffer(language: LiveLanguage): Promise<string | null> {
  try {
    if (localStorage.getItem(declinedKey(language))) return null;
  } catch {
    // Storage is blocked: asking again is the only cost.
  }
  const { locale, availability } = await findLanguagePack(language);
  return availability === "downloadable" ? locale : null;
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
export function downloadLanguagePack(locale: string): void {
  speechRecognitionApi()
    ?.install?.(packFor(locale))
    .then(
      (installed) => {
        if (!installed) console.warn("The speech language pack wasn't installed.");
      },
      (error: unknown) => console.warn("Couldn't download the speech language pack.", error),
    );
}
