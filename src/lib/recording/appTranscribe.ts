// Transcribes with the iOS app's speech plugin, which goes on while the phone is
// locked. The page may sleep or even be replaced meanwhile: the plugin's session
// carries on, and what it heard waits in the app until a page has stored it.

import type { FinalText, SpeechPlugin, SpeechGap, SpeechProblem as PluginProblem, SpeechSession } from "@nextshell/speech/web";
import type { PluginHandle } from "@nextshell/web";
import { joinTranscript } from "@/lib/transcript";
import { RESUME_INDEX_GAP, type FinalChunk } from "@/lib/validation";
import { appLocale, downloadAppLanguage } from "./appLanguage";
import type { GapCause } from "./gap";
import { MIN_OUTAGE_MS, type LiveLanguage, type SpeechProblem, type Transcriber } from "./handleLiveTranscribe";
import { speechSessions, toChunk, type SpeechOwner } from "./speechSessions";

const FLUSH_INTERVAL_MS = 5_000;
export const RETRY_START_MS = 5_000;

const GAP_CAUSES: Record<Exclude<SpeechGap["reason"], "language">, GapCause> = {
  interrupted: "interrupted",
  device: "device",
  failed: "outage",
};
// Another microphone takes over at once, so that is only worth a gap.
const PROBLEMS: Record<PluginProblem, SpeechProblem | null> = { interrupted: "interrupted", device: null, failed: "failed" };

/** The plugin gives loudness as 0 (-50 dB) to 1 (0 dB), the wave takes the amplitude. */
export const toAmplitude = (level: number) => (level <= 0 ? 0 : 10 ** (((level - 1) * 50) / 20));

export interface AppTranscribeOptions {
  speech: PluginHandle<SpeechPlugin>;
  recordingId: string;
  language: LiveLanguage;
  /** When the recording would have started had it never been interrupted. */
  startMs: number;
  /** What was recorded before, when resuming. */
  earlier?: { firstChunkIndex: number; transcript: string };
  /** Stores a chunk, and resolves with whether it is safe on this device. */
  saveChunk: (chunk: FinalChunk) => Promise<boolean>;
  onFlush: () => void;
  onTextUpdate: (final: string, interim: string) => void;
  onProblem: (problem: SpeechProblem | null) => void;
  onGap: (cause: GapCause, fromMs: number, toMs: number) => void;
  onLevel: (level: number) => void;
  /** Muting changed outside the page, on the Lock Screen or in the Dynamic Island. */
  onMuted: (muted: boolean) => void;
  /** A session is running. */
  onStarted: () => void;
}

/** Starts listening, or joins the session already running for this recording. */
export function appTranscribe(options: AppTranscribeOptions): Transcriber {
  const { speech, recordingId, startMs, earlier, saveChunk, onFlush, onTextUpdate, onProblem, onGap, onLevel, onMuted, onStarted } = options;

  let language = options.language;
  let session: string | null = null;
  let muted = false;
  let stopped = false;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let cancelDownload: (() => void) | null = null;

  /** This page's own reason for not listening, which counts before the plugin's. */
  let ownProblem: SpeechProblem | null = null;
  let pluginProblem: SpeechProblem | null = null;
  let shownProblem: SpeechProblem | null = null;
  function showProblem() {
    const next = ownProblem ?? pluginProblem;
    if (next === shownProblem) return;
    shownProblem = next;
    onProblem(next);
  }
  function setOwnProblem(next: SpeechProblem | null) {
    ownProblem = next;
    showProblem();
  }

  /** The text of this page, by chunk index. */
  const chunks = new Map<number, FinalChunk>();
  /** The last chunk `earlier.transcript` has. */
  const lastEarlier = earlier ? earlier.firstChunkIndex - RESUME_INDEX_GAP - 1 : -1;
  let interim = "";
  let showing: ReturnType<typeof setTimeout> | undefined;
  /** Once for all that arrives together, such as hours of text after unlocking the phone. */
  function showTranscript() {
    showing ??= setTimeout(() => {
      showing = undefined;
      const inOrder = [...chunks.values()].sort((a, b) => a.chunk_index - b.chunk_index);
      onTextUpdate([earlier?.transcript, joinTranscript(inOrder)].filter(Boolean).join("\n\n"), interim);
    });
  }

  let beginning: Promise<void> = Promise.resolve();
  let saving: Promise<unknown> = Promise.resolve();

  /** Throws for another recording's text, which then stays in the app for recovery. */
  async function ownerOf(name: string): Promise<SpeechOwner> {
    // Words can arrive before the page has noted whose session it is.
    if (!speechSessions.get(name)) await beginning;
    const owner = speechSessions.get(name);
    if (owner?.recordingId !== recordingId) throw new Error("This text belongs to another recording.");
    return owner;
  }

  async function keep(text: FinalText) {
    const chunk = toChunk(await ownerOf(text.session), text);
    interim = "";
    if (chunk.chunk_index > lastEarlier) chunks.set(chunk.chunk_index, chunk);
    showTranscript();
    // The app deletes its copy once this resolves.
    if (!(await saveChunk(chunk))) throw new Error("The text couldn't be stored on this device.");
  }

  const subscriptions = [
    speech.on("text", (text) => {
      if (!text.isFinal) {
        if (text.session !== session) return;
        interim = text.text;
        return showTranscript();
      }
      const kept = keep(text);
      saving = Promise.all([saving, kept.catch(() => {})]);
      return kept;
    }),
    speech.on("gap", async ({ session: name, start, end, reason }) => {
      const { sessionMs } = await ownerOf(name);
      if (reason === "language" || (end - start) * 1000 < MIN_OUTAGE_MS) return;
      onGap(GAP_CAUSES[reason], sessionMs + start * 1000, sessionMs + end * 1000);
    }),
    speech.on("problem", ({ session: name, problem }) => {
      if (name !== session) return;
      pluginProblem = problem && PROBLEMS[problem];
      showProblem();
    }),
    speech.on("level", ({ level }) => onLevel(muted ? 0 : toAmplitude(level))),
  ];

  // Changes happen one after another, as each takes a moment.
  let changes: Promise<void> = Promise.resolve();
  function change(task: () => Promise<void>): Promise<void> {
    changes = changes.then(task).catch((error: unknown) => console.warn("The app's speech recognition didn't change cleanly.", error));
    return changes;
  }

  // The microphone stays open while muted, or iOS would suspend the app and refuse it when unmuted on the Lock Screen.
  const sendMuted = (isMuted: boolean) => speech.call("setMuted", { isMuted, keepMicrophone: true });

  /** The first chunk index of this page's last session. */
  let firstUsed: number | null = null;
  function nextFirstIndex() {
    if (firstUsed === null) return earlier?.firstChunkIndex ?? 0;
    // Text of the session before may still be on its way.
    return Math.max(firstUsed, ...chunks.keys()) + 1 + RESUME_INDEX_GAP;
  }

  function adopt(running: SpeechSession) {
    session = running.session;
    pluginProblem = running.problem && PROBLEMS[running.problem];
    showProblem();
    if (ownProblem || running.isMuted === muted) return;
    muted = running.isMuted;
    onMuted(muted);
  }

  async function begin() {
    clearTimeout(retryTimer);
    if (stopped) return;
    try {
      const running = await speech.call("getSession");
      const owner = running && speechSessions.get(running.session);
      if (running && owner?.recordingId === recordingId) {
        firstUsed = owner.firstChunkIndex;
        setOwnProblem(null);
        adopt(running);
        if (!running.language.startsWith(language)) void change(useLanguage);
      } else {
        // Left behind by a page that is gone. Its text waits in the app for recovery.
        if (running) await speech.call("stop");
        const found = await appLocale(speech, language);
        if (!found || found.needsDownload) return setOwnProblem("language");
        await speech.call("start", { language: found.locale });
        const started = await speech.call("getSession");
        if (!started) throw new Error("The session ended at once.");
        firstUsed = nextFirstIndex();
        speechSessions.set(started.session, {
          recordingId,
          firstChunkIndex: firstUsed,
          sessionMs: Date.now() - started.elapsed * 1000,
          startMs,
        });
        session = started.session;
        pluginProblem = null;
        setOwnProblem(null);
        if (muted) await sendMuted(true);
      }
      onStarted();
    } catch (error) {
      console.warn("The app couldn't start listening.", error);
      const blocked = error instanceof Error && error.message.includes("isn't allowed");
      setOwnProblem(blocked ? "app-mic-blocked" : "failed");
      if (!blocked) retryTimer = setTimeout(retry, RETRY_START_MS);
    }
  }

  const start = () => change(() => (beginning = begin()));

  function retry() {
    if (stopped) return;
    if (!session) void start();
    else if (!ownProblem) void change(() => sendMuted(muted)); // also makes the plugin try the microphone again
  }

  /** Moves the running session to `language`, downloading it first if needed. */
  async function useLanguage() {
    if (stopped) return;
    if (!session) return void start();
    const wanted = language;
    const found = await appLocale(speech, wanted);
    if (!found || found.needsDownload) {
      // The language before would only turn the new one into nonsense.
      await sendMuted(true);
      setOwnProblem(found ? "downloading" : "language");
      if (!found) return;
      try {
        const cancelled = new Promise<"cancelled">((resolve) => (cancelDownload = () => resolve("cancelled")));
        if ((await Promise.race([downloadAppLanguage(speech, found.locale), cancelled])) === "cancelled") return;
      } catch (error) {
        console.warn("Couldn't download the language.", error);
        return setOwnProblem("language");
      } finally {
        cancelDownload = null;
      }
    }
    await speech.call("setLanguage", { language: found.locale });
    await sendMuted(muted);
    setOwnProblem(null);
  }

  /** After the page slept: the session may have been muted, or have ended. */
  async function catchUp() {
    if (stopped) return;
    const running = await speech.call("getSession");
    if (running && running.session === session) return adopt(running);
    session = null;
    void start();
  }

  async function flush() {
    await saving;
    onFlush();
  }

  void start();
  const flushTimer = setInterval(() => void flush(), FLUSH_INTERVAL_MS);

  let stopping: Promise<void> | null = null;
  return {
    flush,
    retry,
    changeLanguage(next) {
      language = next;
      cancelDownload?.();
      return change(useLanguage);
    },
    setMuted(next) {
      muted = next;
      return change(async () => {
        // Otherwise it is muted already, until the language can be used.
        if (session && !stopped && !ownProblem) await sendMuted(muted);
      });
    },
    pageVisible(visible) {
      if (visible) void change(catchUp);
    },
    stop() {
      cancelDownload?.();
      clearTimeout(retryTimer);
      return (stopping ??= change(async () => {
        stopped = true;
        clearTimeout(retryTimer);
        clearInterval(flushTimer);
        try {
          // Answers once the last words have been sent.
          if (session) await speech.call("stop");
        } finally {
          await flush();
          for (const unsubscribe of subscriptions) unsubscribe();
        }
      }));
    },
  };
}
