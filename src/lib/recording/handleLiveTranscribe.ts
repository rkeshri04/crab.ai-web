// Live transcription with the Web Speech API. Final text is saved in small timed
// segments every few seconds.

import { createTranscriptBuffer, type TranscriptSegment } from "./transcriptBuffer";

export type LiveLanguage = "en" | "es" | "fr" | "de" | "ja";

/** How much speech can be lost if the tab dies without warning. */
const FLUSH_INTERVAL_MS = 5_000;

/** The parts of the Web Speech API result event this module reads (not in every TS DOM lib). */
interface SpeechResultEvent {
  results: ArrayLike<{ isFinal: boolean; 0?: { transcript: string } }>;
}

export interface LiveTranscribeOptions {
  language: LiveLanguage;
  /** What was recorded before, when resuming: its length and text. */
  earlier?: { seconds: number; transcript: string };
  /** Stores a segment of final text. If it throws, the text is offered again on the next flush. */
  saveSegment: (segment: TranscriptSegment) => Promise<void>;
  /** Called after each flush, whether or not there was new text. */
  onFlush: () => void;
  /** The transcript so far, final and interim text together. */
  onTextUpdate: (text: string) => void;
}

export interface LiveTranscribeSession {
  /** Saves any unsaved final text, then stops listening. */
  stop: () => Promise<void>;
  changeLanguage: (lang: LiveLanguage) => Promise<void>;
  /** Saves any unsaved final text now. */
  flush: () => Promise<void>;
}

/** The parts of the Web Speech API's SpeechRecognition this module uses (not in TypeScript's DOM types). */
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: ((event: { error: string; message?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}
type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

export function handleLiveTranscribe(options: LiveTranscribeOptions): LiveTranscribeSession | null {
  const { saveSegment, onFlush, onTextUpdate } = options;

  const speechWindow = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  const AnySpeechRecognition = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;

  if (!AnySpeechRecognition) {
    console.warn("Web Speech API not supported in this browser.");
    return null;
  }

  let currentLanguage: LiveLanguage = options.language;
  let recognition: SpeechRecognitionLike | null = null;
  let recognizing = false;
  let interimTranscript = "";
  let lastProcessedResultIndex = 0;

  let accumulatedTranscript = options.earlier?.transcript ?? "";
  // Segment times continue from where the earlier part ended.
  const unsaved = createTranscriptBuffer(Date.now() - (options.earlier?.seconds ?? 0) * 1000);
  let flushing: Promise<void> = Promise.resolve();

  let isRecording = true;
  let stopRequested = false;
  let restartingRecognition = false;
  let changingLanguage = false; // flag to prevent auto-restart during language change

  function buildRecognition(): SpeechRecognitionLike {
    const rec = new AnySpeechRecognition!();

    switch (currentLanguage) {
      case "es":
        rec.lang = "es-ES";
        break;
      case "fr":
        rec.lang = "fr-FR";
        break;
      case "de":
        rec.lang = "de-DE";
        break;
      case "ja":
        rec.lang = "ja-JP";
        break;
      case "en":
      default:
        rec.lang = "en-US";
        break;
    }

    rec.continuous = true;
    rec.interimResults = true;

    rec.onresult = (event: SpeechResultEvent) => {
      let newFinalText = "";
      interimTranscript = "";

      for (let i = lastProcessedResultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const text = res[0]?.transcript ?? "";
        if (res.isFinal) {
          newFinalText += text + " ";
          lastProcessedResultIndex = i + 1;
        } else {
          interimTranscript += text + " ";
        }
      }

      if (newFinalText.trim() || interimTranscript.trim()) unsaved.heard(Date.now());
      if (newFinalText.trim()) {
        unsaved.addFinal(newFinalText, Date.now());
        accumulatedTranscript = (accumulatedTranscript + " " + newFinalText).trim();
      }

      const combined = [accumulatedTranscript, interimTranscript]
        .filter(Boolean)
        .join(" ")
        .trim();

      onTextUpdate(combined);
    };

    rec.onerror = (event) => {
      if (event.error === "aborted") return;
      console.warn("Speech recognition error", event.error, event.message ?? "", event);
    };

    rec.onend = () => {
      recognizing = false;
      interimTranscript = "";
      // Don't auto-restart if we're changing language, stopping, or already restarting
      if (!stopRequested && isRecording && !restartingRecognition && !changingLanguage) {
        restartingRecognition = true;
        setTimeout(() => {
          restartingRecognition = false;
          startRecognition();
        }, 100);
      } else {
        setTimeout(() => {
          stopRequested = false;
        }, 100);
      }
    };

    return rec;
  }

  function startRecognition() {
    if (recognizing || restartingRecognition) return;
    stopRequested = false;
    lastProcessedResultIndex = 0;
    interimTranscript = "";

    recognition = buildRecognition();

    try {
      recognition.start();
      recognizing = true;
    } catch (e) {
      console.warn("Could not start recognition", e);
    }
  }

  function stopRecognition() {
    if (!recognition) return;
    try {
      stopRequested = true;
      recognition.stop();
    } catch (e) {
      console.warn("Error stopping recognition", e);
    }
    recognizing = false;
  }

  // Flushes run one at a time, so segments are saved in the order they were spoken.
  function flush(): Promise<void> {
    flushing = flushing.then(async () => {
      const segment = unsaved.take();
      if (segment) {
        try {
          await saveSegment(segment);
        } catch (e) {
          unsaved.putBack(segment);
          console.warn("Failed to save the transcript locally", e);
        }
      }
      onFlush();
    });
    return flushing;
  }

  const stop = async () => {
    if (!isRecording) return;
    clearInterval(flushIntervalId);
    await flush();
    stopRecognition();
    isRecording = false;
  };

  const changeLanguage = async (lang: LiveLanguage) => {
    // Save what was said in the previous language before switching.
    await flush();
    if (!isRecording) return;

    // Set flag to prevent auto-restart during language change
    changingLanguage = true;
    currentLanguage = lang;

    if (recognizing) {
      stopRecognition();
      setTimeout(() => {
        changingLanguage = false;
        if (isRecording) startRecognition();
      }, 200);
    } else {
      changingLanguage = false;
    }
  };

  // boot the recognition + periodic flusher immediately
  startRecognition();
  const flushIntervalId = window.setInterval(() => void flush(), FLUSH_INTERVAL_MS);

  return { stop, changeLanguage, flush };
}
