// The parts of the browser's Web Speech API this app uses. TypeScript's DOM types
// don't have them.

export type LiveLanguage = "en" | "es" | "fr" | "de" | "ja";

export const SPEECH_LOCALES: Record<LiveLanguage, string> = { en: "en-US", es: "es-ES", fr: "fr-FR", de: "de-DE", ja: "ja-JP" };

// A language, perhaps its script, then a two-letter region. Numbered regions such as es-419 don't match.
const REGIONAL_TAG = /^([a-z]+)(?:-[a-z]{4})?-([a-z]{2})(?:-|$)/i;

/** Pick the locale to recognize `language` in: the first of the `preferred` ones with a region of its own, else the default. */
export function speechLocale(language: LiveLanguage, preferred: readonly string[]): string {
  for (const tag of preferred) {
    const [, base, region] = REGIONAL_TAG.exec(tag) ?? [];
    if (base?.toLowerCase() === language) return `${language}-${region.toUpperCase()}`;
  }
  return SPEECH_LOCALES[language] ?? SPEECH_LOCALES.en;
}

export interface SpeechResultEvent {
  results: ArrayLike<{ isFinal: boolean; 0?: { transcript: string } }>;
}

export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  /** Transcribe on this device instead of on the browser's server. */
  processLocally?: boolean;
  onaudiostart: (() => void) | null;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: ((event: { error: string; message?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

/** Whether a language can be transcribed on this device. */
export type OnDeviceAvailability = "unavailable" | "downloadable" | "downloading" | "available";

interface OnDeviceOptions {
  langs: string[];
  processLocally: boolean;
}

export interface SpeechRecognitionApi {
  new (): SpeechRecognitionLike;
  /** Only in browsers that offer on-device recognition (Chrome 139 and later). */
  available?(options: OnDeviceOptions): Promise<OnDeviceAvailability>;
  /** Downloads the language pack. Needs a click or key press. */
  install?(options: OnDeviceOptions): Promise<boolean>;
}

/** The browser's speech recognition, if it has any. */
export function speechRecognitionApi(): SpeechRecognitionApi | undefined {
  const speechWindow = window as unknown as {
    SpeechRecognition?: SpeechRecognitionApi;
    webkitSpeechRecognition?: SpeechRecognitionApi;
  };
  return speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
}
