// A live recording: speech recognition and the watch for it hanging, marked
// moments, the local queues, the upload to the server, and keeping the computer awake.

import type { LiveActivityPlugin } from "@nextshell/live-activity/web";
import type { SpeechPlugin } from "@nextshell/speech/web";
import type { PluginHandle } from "@nextshell/web";
import type { FinalChunk } from "@/lib/validation";
import { activityLog } from "./activity";
import { appTranscribe } from "./appTranscribe";
import { createChunkSync, type UploadChunks } from "./chunkSync";
import { toGap, type GapCause, type RecordingGap } from "./gap";
import { handleLiveTranscribe, MIN_OUTAGE_MS, type LiveLanguage, type SpeechProblem, type Transcriber } from "./handleLiveTranscribe";
import { localChunkStore, localMarkStore } from "./indexedDb";
import { createMarkQueue, type UploadMarks } from "./markQueue";
import { createMicLevelMeter } from "./micLevel";
import { createRecordingActivity } from "./recordingActivity";
import { holdRecordingLock } from "./recordingLock";
import { createRecordingStore } from "./recordingStore";
import { keepScreenAwake, type ScreenAwakeStatus } from "./screenWakeLock";
import { losesMicWhenHidden, watchForSleep } from "./sleepWatch";
import { elapsedSeconds } from "./transcriptBuffer";

/** How often a live recording tells the server it's still going, spoken or silent. */
const HEARTBEAT_INTERVAL_MS = 30_000;

/** Where an earlier part of a resumed recording left off. */
export interface ResumePoint {
  /** The index for the first new chunk. */
  firstChunkIndex: number;
  /** Seconds recorded so far. */
  seconds: number;
  transcript: string;
}

/** Set to transcribe with the iOS app instead of the browser, also while the phone is locked. */
export interface AppRecording {
  speech: PluginHandle<SpeechPlugin>;
  /** The Lock Screen and Dynamic Island, if the app has them. */
  liveActivity: PluginHandle<LiveActivityPlugin> | null;
  title: string;
  /** Muted or unmuted from there. */
  onMuted: (muted: boolean) => void;
  /** Stop & save was tapped there, which still has to be confirmed. */
  onStopPressed: () => void;
}

export interface RecorderOptions {
  app?: AppRecording;
  /** The recording's id in Supabase. */
  recordingId: string;
  language: LiveLanguage;
  resume?: ResumePoint;
  upload: UploadChunks;
  uploadMarks: UploadMarks;
  /** Marks the recording as active on the server and resolves with the time it stored. */
  heartbeat: () => Promise<string>;
  /** The transcript so far: final text in paragraphs, and the words that may still change. */
  onTextUpdate: (final: string, interim: string) => void;
  /** Whether the screen is being kept awake. */
  onScreenAwake: (status: ScreenAwakeStatus) => void;
  /** The computer slept, the page was frozen, or recognition hung or failed; recording has carried on since. */
  onGap: (gap: RecordingGap) => void;
  /** Speech isn't being transcribed, for this reason, or (null) is again. */
  onSpeechProblem: (problem: SpeechProblem | "unsupported" | null) => void;
  /** Speech is being transcribed on this device, as the browser's server isn't responding. */
  onOnDevice: (onDevice: boolean) => void;
  /** The microphone's loudness, many times a second while it is listening. */
  onMicLevel: (level: number) => void;
  /** Whether the text is also being kept on this device. */
  onLocalCopy: (kept: boolean) => void;
}

export interface Recorder {
  changeLanguage(language: LiveLanguage): Promise<void>;
  /** Stops or resumes listening. The recording and its clock carry on. */
  setMuted(muted: boolean): void;
  /** Tries to listen again after a speech problem. */
  retryListening(): void;
  /** Marks this moment and returns it, in seconds into the recording. */
  mark(): number;
  /** Uploads everything final so far, without waiting for the next flush. Throws if it doesn't get through. */
  sendLatest(): Promise<void>;
  /** Stops listening and lets go of the recording. Text and marks not yet on the server stay queued locally. */
  stop(): Promise<void>;
  /**
   * Stop & Save: stops listening, then hands `finalize` whatever the server
   * doesn't have yet, and the recording's length. Local data is deleted only
   * after `finalize` succeeds; if it throws, everything is kept and save() can
   * be called again.
   */
  save(finalize: (unsynced: FinalChunk[], seconds: number) => Promise<void>): Promise<void>;
}

/** Starts recording, or returns null when the browser has no speech recognition. */
export function startRecorder(options: RecorderOptions): Recorder | null {
  const { app, recordingId, language, resume, upload, uploadMarks, heartbeat, onTextUpdate, onScreenAwake, onGap, onSpeechProblem, onOnDevice, onMicLevel, onLocalCopy } = options;
  const startMs = Date.now() - (resume?.seconds ?? 0) * 1000;
  const store = createRecordingStore(localChunkStore(recordingId), resume?.firstChunkIndex ?? 0, onLocalCopy);
  const sync = createChunkSync(store, upload);
  const syncInBackground = () =>
    sync().catch((error: unknown) => console.warn("Couldn't upload the transcript yet; will retry.", error));
  const marks = createMarkQueue(localMarkStore(recordingId), uploadMarks);
  const syncMarksInBackground = () => marks.sync().catch((error: unknown) => console.warn("Couldn't upload marks yet; will retry.", error));

  const reportGap = (cause: GapCause, fromMs: number, toMs: number) => onGap(toGap(cause, startMs, fromMs, toMs));
  let muted = false;
  // Runs after every periodic flush, so a failed upload is retried then.
  const onFlush = () => {
    void syncInBackground();
    void syncMarksInBackground();
  };

  // Of its own, as it would compete with the app for the microphone.
  const meter = app ? null : createMicLevelMeter((speech) => browser?.micSample(speech), onMicLevel);
  const browser = app ? null : handleLiveTranscribe({
    language,
    earlier: resume,
    saveSegment: store.append,
    onFlush,
    onTextUpdate,
    onProblem: onSpeechProblem,
    // Opened only now, so the meter never asks for the microphone a second time.
    onListening: meter?.open,
    onStall: (fromMs, toMs) => reportGap("stall", fromMs, toMs),
    onOutage: (fromMs, toMs) => reportGap("outage", fromMs, toMs),
    onEngine: onOnDevice,
  });
  const activity =
    app?.liveActivity &&
    createRecordingActivity({
      plugin: app.liveActivity,
      recordingId,
      title: app.title,
      startMs,
      onMutePressed: () => transcription?.pageVisible(true), // asks the app how things stand
      onStopPressed: app.onStopPressed,
    });
  const transcription: Transcriber | null = app
    ? appTranscribe({
        speech: app.speech,
        recordingId,
        language,
        startMs,
        earlier: resume,
        saveChunk: store.put,
        onFlush,
        onTextUpdate,
        onProblem: onSpeechProblem,
        onGap: reportGap,
        onLevel: onMicLevel,
        onMuted: (next) => {
          muted = next;
          app.onMuted(next);
          activity?.show(next);
        },
        onStarted: () => activity?.show(muted),
      })
    : browser;
  if (!transcription) {
    onSpeechProblem("unsupported");
    return null;
  }

  // Other tabs and devices leave the recording alone while these are held up.
  const releaseLock = holdRecordingLock(recordingId);
  let beating: Promise<void> = Promise.resolve();
  const beat = () => {
    beating = heartbeat().then(
      (activityAt) => activityLog.set(recordingId, activityAt),
      (error: unknown) => console.warn("Couldn't mark the recording as active.", error),
    );
  };
  beat();
  const heartbeatId = window.setInterval(beat, HEARTBEAT_INTERVAL_MS);

  if (app) onScreenAwake("unneeded");
  const releaseScreen = app ? () => {} : keepScreenAwake(onScreenAwake);
  // The app goes on while the page sleeps, and reports what it missed itself.
  const hiddenIsGap = !app && losesMicWhenHidden();
  const stopWatching = watchForSleep((fromMs, toMs) => {
    beat(); // tell other devices at once that this recording is still going
    if (!browser) return void transcription.flush();
    // Its stream can stay silent after iOS took the microphone. The new recognizer's audio opens it again.
    if (hiddenIsGap) meter?.pause();
    browser.restart(fromMs);
    void browser.flush();
    // Nothing said while muted was going to be transcribed anyway.
    if (!muted && toMs - fromMs >= MIN_OUTAGE_MS) reportGap(hiddenIsGap ? "hidden" : "sleep", fromMs, toMs);
  }, hiddenIsGap);

  const visibilityChanged = () => {
    const visible = document.visibilityState !== "hidden";
    transcription.pageVisible(visible);
    // A hidden page may be closed or frozen without further warning.
    if (!visible) void transcription.flush();
  };
  const flushNow = () => void transcription.flush();
  const reconnected = () => {
    browser?.reconnected();
    void syncInBackground();
    void syncMarksInBackground();
  };
  const disconnected = () => browser?.disconnected();
  document.addEventListener("visibilitychange", visibilityChanged);
  window.addEventListener("pagehide", flushNow);
  window.addEventListener("online", reconnected);
  window.addEventListener("offline", disconnected);

  /** The recording's length, fixed when it stops. */
  let stoppedSeconds: number | null = null;

  async function stopListening() {
    stopWatching();
    meter?.close();
    activity?.end();
    releaseScreen();
    document.removeEventListener("visibilitychange", visibilityChanged);
    window.removeEventListener("pagehide", flushNow);
    window.removeEventListener("online", reconnected);
    window.removeEventListener("offline", disconnected);
    stoppedSeconds ??= elapsedSeconds(startMs, Date.now());
    await transcription!.stop();
  }

  let released = false;
  function release() {
    if (released) return;
    released = true;
    window.clearInterval(heartbeatId);
    releaseLock();
  }

  return {
    changeLanguage: transcription.changeLanguage,
    retryListening: transcription.retry,
    mark() {
      const atSeconds = stoppedSeconds ?? elapsedSeconds(startMs, Date.now());
      marks.add(atSeconds);
      return atSeconds;
    },
    async sendLatest() {
      await transcription.flush();
      await sync();
    },
    setMuted(next) {
      muted = next;
      if (muted) meter?.pause(); // the recognizer's next audio opens it again
      void transcription.setMuted(muted);
      activity?.show(muted);
    },
    async stop() {
      if (released) return;
      await stopListening();
      // Recovery may take over once the last upload and heartbeat have settled.
      void Promise.all([syncInBackground(), syncMarksInBackground(), beating]).then(release);
    },
    async save(finalize) {
      await stopListening();
      // Alongside the text, so neither waits for the other to succeed. Marks that
      // don't get through stay queued for recovery, and never fail the save.
      const marksSent = syncMarksInBackground();
      // Upload in batches first, so little is left to send with `finalize`.
      // If this fails, `finalize` sends whatever is still pending.
      await sync().catch((error: unknown) => console.warn("Couldn't upload the transcript before saving.", error));
      await finalize(await store.pending(), stoppedSeconds!);
      // The recording is saved; leftover local data must not turn that into a failure.
      await store.clear().catch((error: unknown) => console.warn("Couldn't clear the local transcript.", error));
      activityLog.remove(recordingId);
      await marksSent; // recovery may take over once this lets go
      release();
    },
  };
}
