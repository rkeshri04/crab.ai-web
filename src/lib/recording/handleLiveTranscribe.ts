// Service to manage live transcription using Web Speech API + IndexedDB text-chunk buffering.

import { addChunk, addRecordingMeta, ChunkRecord, RecordingRecordMeta } from "./indexedDb";

export type LiveLanguage = "en" | "es" | "fr" | "de" | "ja";

/** The parts of the Web Speech API result event this module reads (not in every TS DOM lib). */
interface SpeechResultEvent {
  results: ArrayLike<{ isFinal: boolean; 0?: { transcript: string } }>;
}

export interface LiveTranscribeCallbacks {
  onStatus?: (status: string) => void;
  onTextUpdate?: (text: string) => void; // combined accumulated + interim
  onLanguageChange?: (lang: LiveLanguage) => void;
}

export interface LiveTranscribeOptions {
  title: string;
  language: LiveLanguage;
  flushIntervalMs?: number; // default 30s
  callbacks?: LiveTranscribeCallbacks;
}

export interface LiveTranscribeSession {
  id: string; // local recording session id
  language: LiveLanguage;
  isRecording: boolean;
  stop: () => Promise<void>;
  changeLanguage: (lang: LiveLanguage) => Promise<void>;
  /** current accumulated transcript (final-only, no interim) */
  getTranscript: () => string;
  /** force an immediate chunk flush to IndexedDB */
  forceFlush: () => Promise<void>;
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

function createLocalRecordingId(): string {
  const maybeCrypto = (globalThis as { crypto?: Crypto }).crypto;
  const uuid = maybeCrypto?.randomUUID ? maybeCrypto.randomUUID() : Math.random().toString(36).slice(2);
  return `local-${uuid}`;
}

export function handleLiveTranscribe(options: LiveTranscribeOptions): LiveTranscribeSession | null {
  const { title, language, flushIntervalMs = 30000, callbacks } = options;

  const speechWindow = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  const AnySpeechRecognition = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;

  if (!AnySpeechRecognition) {
    callbacks?.onStatus?.("Web Speech API not supported in this browser.");
    return null;
  }

  const recordingId = createLocalRecordingId();
  let currentLanguage: LiveLanguage = language;
  let recognition: SpeechRecognitionLike | null = null;
  let recognizing = false;
  let interimTranscript = "";
  let lastProcessedResultIndex = 0;

  let accumulatedTranscript = "";
  let lastFlushedLength = 0;
  let flushIntervalId: number | undefined;
  // track when the recording started, to compute per-chunk timing in seconds
  const recordingStartTimeMs = Date.now();

  let isRecording = true;
  let isPaused = false;
  let stopRequested = false;
  let restartingRecognition = false;
  let changingLanguage = false; // flag to prevent auto-restart during language change

  callbacks?.onStatus?.("Recording… speak into your microphone.");

  // Persist basic metadata immediately in IndexedDB
  const meta: RecordingRecordMeta = {
    recordingId,
    title,
    language: currentLanguage,
    createdAt: Date.now(),
  };
  // fire-and-forget
  void addRecordingMeta(meta).catch((e) => {
    console.warn("Failed to store recording meta in IndexedDB", e);
  });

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

      if (newFinalText.trim()) {
        accumulatedTranscript = (accumulatedTranscript + " " + newFinalText).trim();
      }

      const combined = [accumulatedTranscript, interimTranscript]
        .filter(Boolean)
        .join(" ")
        .trim();

      callbacks?.onTextUpdate?.(combined || "");
    };

    rec.onerror = (event) => {
      if (event.error === "aborted") return;
      console.warn("Speech recognition error", event.error, event.message ?? "", event);
    };

    rec.onend = () => {
      recognizing = false;
      interimTranscript = "";
      // Don't auto-restart if we're changing language, stopping, paused, or already restarting
      if (!stopRequested && isRecording && !isPaused && !restartingRecognition && !changingLanguage) {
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

  async function flushTextChunk(soft = false) {
    if (!recordingId) return;
    const currentText = accumulatedTranscript;
    if (!currentText || currentText.length === 0) return;

    const newText = currentText.slice(lastFlushedLength);
    const delta = newText.trim();
    if (!delta) return;

    console.log(`[handleLiveTranscribe] Flushing chunk for ${recordingId}:`, {
      deltaLength: delta.length,
      preview: delta.substring(0, 50),
      soft,
    });

    const nowMs = Date.now();
    // seconds since recording started
    const elapsedSeconds = Math.floor((nowMs - recordingStartTimeMs) / 1000);

    const chunk: ChunkRecord = {
      recordingId,
      sequence: nowMs, // simple increasing order
      text: delta,
      createdAt: nowMs,
      status: "pending",
      startTime: lastFlushedLength === 0 ? 0 : undefined,
      endTime: elapsedSeconds,
    };

    try {
      await addChunk(chunk);
      lastFlushedLength = currentText.length;
      console.log(`[handleLiveTranscribe] Chunk saved to IndexedDB. New lastFlushedLength: ${lastFlushedLength}`);
      if (!soft) {
        callbacks?.onStatus?.("Chunk saved locally.");
      }
    } catch (e) {
      console.warn("Failed to save chunk to IndexedDB", e);
    }
  }

  // public API: stop session, flush remaining text and stop recognition
  const stop = async () => {
    if (!isRecording) return;
    await flushTextChunk();

    if (flushIntervalId !== undefined) {
      clearInterval(flushIntervalId);
    }

    stopRecognition();
    isRecording = false;
    isPaused = false;
    callbacks?.onStatus?.("Recording stopped.");
  };

  const changeLanguage = async (lang: LiveLanguage) => {
    // Flush any accumulated final text so far before switching languages,
    // and make sure all pending chunks are written to LocalDB so nothing is lost.
    if (flushIntervalId !== undefined) {
      clearInterval(flushIntervalId);
      flushIntervalId = undefined;
    }

    await flushTextChunk(true);

    // Set flag to prevent auto-restart during language change
    changingLanguage = true;
    currentLanguage = lang;
    callbacks?.onLanguageChange?.(lang);

    if (recognizing) {
      stopRecognition();
      setTimeout(() => {
        changingLanguage = false;
        startRecognition();
      }, 200);
    } else {
      changingLanguage = false;
    }

    // restart periodic flushing with the new recognition instance
    flushIntervalId = window.setInterval(() => {
      void flushTextChunk(true);
    }, flushIntervalMs);
  };

  const getTranscript = () => accumulatedTranscript;
  const forceFlush = async () => {
    await flushTextChunk();
  };

  // boot the recognition + periodic flusher immediately
  startRecognition();
  flushIntervalId = window.setInterval(() => {
    void flushTextChunk(true);
  }, flushIntervalMs);

  return {
    id: recordingId,
    language: currentLanguage,
    isRecording,
    stop,
    changeLanguage,
    getTranscript,
    forceFlush,
  };
}
