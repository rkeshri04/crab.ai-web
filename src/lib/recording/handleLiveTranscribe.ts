// Live transcription with the Web Speech API. Final text is saved in small timed
// segments every few seconds. A recognizer that ends is replaced; one that fails
// is reported, and retried unless only the user can fix it. One that hangs while
// the microphone hears speech, or never starts, is replaced too. When the browser
// is offline, its speech server can't be reached or recognition keeps hanging, it
// switches to on-device recognition, if that is installed. It listens for the
// user's regional accent where that works.

import { startsParagraph } from "@/lib/transcript";
import { watchMicPermission } from "./micPermission";
import { findLanguagePack } from "./onDeviceSpeech";
import { speechLocale, speechRecognitionApi, type LiveLanguage, type SpeechRecognitionLike } from "./speechApi";
import { createStallWatch } from "./stallWatch";
import { createTranscriptBuffer, type TranscriptSegment } from "./transcriptBuffer";

export type { LiveLanguage };

/** How much speech can be lost if the tab dies without warning. */
const FLUSH_INTERVAL_MS = 5_000;
/** How long stopping waits for the recognizer to deliver its last words. */
export const LAST_WORDS_TIMEOUT_MS = 3_000;
/** The pause before replacing a recognizer that ended normally. */
const RESTART_DELAY_MS = 100;
/** Retries after a failure wait this long, then twice as long each time, up to the maximum. */
const FIRST_RETRY_MS = 1_000;
export const MAX_RETRY_MS = 30_000;
/** A recognizer that has heard audio this long without an error is working again. */
export const WORKING_AFTER_MS = 5_000;
/** A recognizer with neither audio nor a result after this long never started. */
export const START_TIMEOUT_MS = 10_000;
/** A shorter failure isn't reported as a gap. */
export const MIN_OUTAGE_MS = 3_000;
/** For this long after a hidden page is shown, a refused microphone is only not back yet. */
export const RETURN_GRACE_MS = 10_000;
/** This many network errors with no result in between, and the server counts as out of reach. */
export const NETWORK_ERRORS_BEFORE_ON_DEVICE = 2;
/** This many hangs with no result in between, and the engine in use counts as failing. */
export const HANGS_BEFORE_ON_DEVICE = 2;
/** How long after leaving a server that kept hanging it gets another try. No event would say when. */
export const SERVER_RETRY_MS = 5 * 60_000;

/** Why speech isn't being transcribed. */
export type SpeechProblem =
  /** The microphone, or speech recognition itself, isn't allowed. */
  | "mic-blocked"
  | "no-microphone"
  | "network"
  /** The browser can't transcribe the chosen language. */
  | "language"
  | "failed"
  /** In the iOS app: the microphone is off in the iPhone's settings. */
  | "app-mic-blocked"
  /** In the iOS app: a call or another app has the microphone. */
  | "interrupted"
  /** In the iOS app: the chosen language is still being downloaded. */
  | "downloading";

const PROBLEMS: Record<string, SpeechProblem> = {
  "not-allowed": "mic-blocked",
  "service-not-allowed": "mic-blocked",
  "audio-capture": "no-microphone",
  network: "network",
  "language-not-supported": "language",
};

/** Retrying can't help until the user changes something. */
const needsUser = (problem: SpeechProblem) => problem === "mic-blocked" || problem === "language";

export interface LiveTranscribeOptions {
  language: LiveLanguage;
  /** What was recorded before, when resuming: its length and text. */
  earlier?: { seconds: number; transcript: string };
  /** Stores a segment of final text. If it throws, the text is offered again on the next flush. */
  saveSegment: (segment: TranscriptSegment) => Promise<void>;
  /** Called after each flush, whether or not there was new text. */
  onFlush: () => void;
  /** The transcript so far: final text in paragraphs, and the words that may still change. */
  onTextUpdate: (final: string, interim: string) => void;
  /** Speech stopped being transcribed for this reason, or (null) is working again. */
  onProblem: (problem: SpeechProblem | null) => void;
  /** The recognizer is running and hearing the microphone, so access to it is granted. */
  onListening?: () => void;
  /** The recognizer hung and is being replaced; speech between these times is missing. */
  onStall?: (fromMs: number, toMs: number) => void;
  /** Speech recognition failed between these times, and works or isn't needed again. */
  onOutage?: (fromMs: number, toMs: number) => void;
  /** Recognition moved to this device, or (false) back to the browser's server. */
  onEngine?: (onDevice: boolean) => void;
}

/** Something that turns the microphone into text: the browser here, or the iOS app (appTranscribe.ts). */
export interface Transcriber {
  /** Stops listening, waiting for the last words, and saves all unsaved text. */
  stop: () => Promise<void>;
  changeLanguage: (lang: LiveLanguage) => Promise<void>;
  /** Muting stops listening, keeping the last words; unmuting starts again. */
  setMuted: (muted: boolean) => Promise<void>;
  /** Saves any unsaved final text now. */
  flush: () => Promise<void>;
  /** Starts listening now if no recognizer is running, without waiting for the next retry. */
  retry: () => void;
  /** The page was hidden, or is shown again: starts listening if that had stopped. */
  pageVisible: (visible: boolean) => void;
}

/** The browser's own speech recognition, which stops when the page sleeps. */
export interface LiveTranscribeSession extends Transcriber {
  /** The network is gone: moves to on-device recognition, if it is installed. */
  disconnected: () => void;
  /** The network is back: goes back to the browser's server, or tries again now. */
  reconnected: () => void;
  /**
   * Replaces the recognizer, which may be dead after the computer slept. Words
   * it hadn't finalized are kept, as heard at `heardUntilMs`.
   */
  restart: (heardUntilMs: number) => void;
  /** Whether the microphone hears speech right now. Without these, hangs go unnoticed. */
  micSample: (speech: boolean) => void;
}

/** Starts listening, or returns null when the browser has no speech recognition. */
export function handleLiveTranscribe(options: LiveTranscribeOptions): LiveTranscribeSession | null {
  const { saveSegment, onFlush, onTextUpdate, onProblem, onListening, onStall, onOutage, onEngine } = options;

  const Recognition = speechRecognitionApi();
  if (!Recognition) {
    console.warn("Web Speech API not supported in this browser.");
    return null;
  }

  let currentLanguage: LiveLanguage = options.language;
  let interimTranscript = "";
  let finalTranscript = options.earlier?.transcript ?? "";
  /** When the last paragraph began; null before the first new one, so resumed text starts below the earlier. */
  let paragraphStart: number | null = null;
  // Segment times continue from where the earlier part ended.
  const unsaved = createTranscriptBuffer(Date.now() - (options.earlier?.seconds ?? 0) * 1000);
  let flushing: Promise<void> = Promise.resolve();
  const stallWatch = createStallWatch();

  /** The running recognizer, if any. */
  let recognition: SpeechRecognitionLike | null = null;
  /** Set while stop() waits for the running recognizer to end. */
  let onEnded: (() => void) | null = null;
  let nextStart: ReturnType<typeof setTimeout> | undefined;
  let workingCheck: ReturnType<typeof setTimeout> | undefined;
  let startCheck: ReturnType<typeof setTimeout> | undefined;
  let serverRetry: ReturnType<typeof setTimeout> | undefined;
  let problem: SpeechProblem | null = null;
  /** When speech stopped being transcribed, until it is again. */
  let lostSince: number | null = null;
  let failures = 0;
  /** The running recognizer has given neither audio nor a result yet. */
  let awaitingAudio = false;
  let micAllowed = false;
  /** A recognizer has had audio, so the microphone was allowed. */
  let hadAudio = false;
  /** A stop or language change is in progress, so nothing else may start a recognizer. */
  let held = false;
  let stopped = false;
  /** The user muted the microphone: no recognizer may run. */
  let muted = false;
  let onDevice = false;
  /** The region of the language pack in use, while on the device. */
  let packLocale = "";
  /** The server has given results in this language. */
  let serverHeard = false;
  /** The server didn't manage the user's region, so it gets the default one. */
  let useDefaultRegion = false;
  let offline = false;
  let hidden = false;
  /** When the page was last shown after being hidden. */
  let shownAt = -Infinity;
  /** Network errors since the last result. */
  let networkErrors = 0;
  /** Recognizers that hung or never started since the last result. */
  let hangs = 0;
  /** The server has had its timed retry, and hasn't given a result since. */
  let serverRetried = false;
  /** On-device recognition didn't work, so it isn't tried again until something changes. */
  let onDeviceFailed = false;

  function keepFinal(text: string, atMs: number) {
    const startTime = unsaved.addFinal(text, atMs);
    if (startTime === null) return;
    const newParagraph = startsParagraph(startTime, paragraphStart);
    if (newParagraph) paragraphStart = startTime;
    finalTranscript = [finalTranscript, text.trim()].filter(Boolean).join(newParagraph ? "\n\n" : " ");
  }

  /** Words a recognizer never finalized would be lost with it. */
  function keepInterim(heardUntilMs: number) {
    if (interimTranscript.trim()) keepFinal(interimTranscript.trim(), heardUntilMs);
    interimTranscript = "";
    showTranscript();
  }

  function showTranscript() {
    onTextUpdate(finalTranscript, interimTranscript.trim());
  }

  function setProblem(next: SpeechProblem | null, sinceMs = Date.now()) {
    // While muted or changing over, nothing said is meant to be transcribed.
    if (next && !muted && !held) lostSince ??= sinceMs;
    if (next === problem) return;
    problem = next;
    onProblem(next);
  }

  /** Stops showing a problem. An outage goes on until a recognizer works. */
  function clearProblem() {
    failures = 0;
    setProblem(null);
  }

  function endOutage(atMs: number) {
    if (lostSince === null) return;
    if (atMs - lostSince >= MIN_OUTAGE_MS) onOutage?.(lostSince, atMs);
    lostSince = null;
  }

  /** The running recognizer works, and has been hearing since `sinceMs`. */
  function working(sinceMs = Date.now()) {
    clearProblem();
    endOutage(sinceMs);
  }

  function setOnDevice(next: boolean) {
    if (!next) clearTimeout(serverRetry);
    if (next === onDevice) return;
    onDevice = next;
    onEngine?.(next);
  }

  /** Goes back to the browser's server, forgetting what went wrong with either engine. */
  function backToServer() {
    networkErrors = hangs = 0;
    onDeviceFailed = serverRetried = false;
    setOnDevice(false);
  }

  function giveUpOnDevice() {
    onDeviceFailed = true;
    hangs = 0;
    setOnDevice(false);
  }

  const serverLocale = () => speechLocale(currentLanguage, useDefaultRegion ? [] : navigator.languages);

  const serverUnreachable = () => offline || networkErrors >= NETWORK_ERRORS_BEFORE_ON_DEVICE;

  /** The browser's server isn't working, and on-device recognition hasn't been ruled out. */
  const needsOnDevice = () =>
    (serverUnreachable() || hangs >= HANGS_BEFORE_ON_DEVICE) && !onDevice && !onDeviceFailed && !(problem && needsUser(problem));

  async function switchToOnDevice() {
    if (!needsOnDevice()) return;
    const language = currentLanguage;
    const pack = await findLanguagePack(language);
    // Much may have happened while asking: results, a stop or another language.
    if (pack.availability !== "available" || held || stopped || language !== currentLanguage || !needsOnDevice()) return;
    const onlyHangs = !serverUnreachable();
    abort(Date.now());
    packLocale = pack.locale;
    hangs = 0; // the device gets its own count
    setOnDevice(true);
    clearProblem();
    start();
    if (onlyHangs && !serverRetried) serverRetry = setTimeout(retryServer, SERVER_RETRY_MS);
  }

  /** Moves from the device back to the server, keeping the on-device engine's last words. */
  function returnToServer(timedRetry = false) {
    return transition(async () => {
      if (stopped || !onDevice) return;
      held = true;
      await finishRecognition();
      backToServer();
      serverRetried = timedRetry;
      clearProblem();
      held = false;
      start();
      void switchToOnDevice(); // gone offline meanwhile: no event will say so again
    });
  }

  function retryServer() {
    if (!offline) void returnToServer(true); // offline, the `online` event will say when
  }

  /** Counts a recognizer that hung or never started. */
  function countHang() {
    // A region that has never given a result may be why.
    if (!onDevice && !serverHeard) useDefaultRegion = true;
    if (++hangs < HANGS_BEFORE_ON_DEVICE) return;
    if (onDevice) giveUpOnDevice();
    else void switchToOnDevice();
  }

  function scheduleStart(delayMs: number) {
    clearTimeout(nextStart);
    nextStart = setTimeout(start, delayMs);
  }

  /** Starts again after a pause that grows with each failure in a row, and returns that pause. */
  function retryLater() {
    const delayMs = Math.min(MAX_RETRY_MS, FIRST_RETRY_MS * 2 ** failures++);
    scheduleStart(delayMs);
    return delayMs;
  }

  function stopAwaitingAudio() {
    awaitingAudio = false;
    clearTimeout(startCheck);
    startCheck = undefined;
  }

  /** Times the running recognizer's start, but not while a permission prompt may be open. */
  function watchStart() {
    if (!awaitingAudio || startCheck !== undefined || !(micAllowed || hadAudio)) return;
    startCheck = setTimeout(neverStarted, START_TIMEOUT_MS);
  }

  function neverStarted() {
    console.warn("Speech recognition didn't start; replacing it.");
    abort(Date.now());
    setProblem("failed", Date.now() - START_TIMEOUT_MS);
    retryLater();
    countHang();
  }

  /** Lets go of the running recognizer; its late events are ignored. */
  function detach() {
    clearTimeout(workingCheck);
    stopAwaitingAudio();
    const old = recognition;
    recognition = null;
    if (old) old.onaudiostart = old.onresult = old.onerror = old.onend = null;
    return old;
  }

  function start() {
    clearTimeout(nextStart);
    if (muted) return;
    const rec = new Recognition!();
    const local = onDevice;
    if (local) rec.processLocally = true;
    rec.lang = local ? packLocale : serverLocale();
    rec.continuous = true;
    rec.interimResults = true;

    let processed = 0; // results of this recognizer already kept as final
    let failure: SpeechProblem | null = null;
    const startedAt = Date.now();

    /** Safari refuses a page that isn't on screen with the same error as a blocked microphone. */
    const refusedWhileAway = () =>
      problem !== "mic-blocked" && (hidden || startedAt < shownAt || Date.now() - shownAt < RETURN_GRACE_MS);

    const heardAudio = () => {
      hadAudio = true;
      stopAwaitingAudio();
    };

    rec.onaudiostart = () => {
      heardAudio();
      const since = Date.now();
      if (problem === "mic-blocked" || problem === "no-microphone") working();
      else if (problem || lostSince !== null) workingCheck = setTimeout(working, WORKING_AFTER_MS, since);
      if (!muted) onListening?.();
    };

    rec.onresult = (event) => {
      let newFinalText = "";
      interimTranscript = "";

      for (let i = processed; i < event.results.length; i++) {
        const res = event.results[i];
        const text = res[0]?.transcript ?? "";
        if (res.isFinal) {
          newFinalText += text + " ";
          processed = i + 1;
        } else {
          interimTranscript += text + " ";
        }
      }

      heardAudio();
      working();
      networkErrors = hangs = 0;
      if (!local) {
        serverHeard = true;
        serverRetried = false;
      }
      stallWatch.reset();
      if (newFinalText.trim() || interimTranscript.trim()) unsaved.heard(Date.now());
      if (newFinalText.trim()) keepFinal(newFinalText, Date.now());

      showTranscript();
    };

    rec.onerror = (event) => {
      if (event.error === "aborted") return;
      // Silence: recognition itself is fine.
      if (event.error === "no-speech") return working();
      console.warn("Speech recognition error", event.error, event.message ?? "");
      // Not a problem to show: the recognizer that follows uses the default region.
      if (!local && event.error === "language-not-supported" && rec.lang !== speechLocale(currentLanguage, [])) {
        useDefaultRegion = true;
        return;
      }
      failure = PROBLEMS[event.error] ?? "failed";
      // A microphone problem would stop either engine. Anything else from the
      // on-device one is its own fault, so the server gets another chance.
      if (local && failure !== "mic-blocked" && failure !== "no-microphone") {
        giveUpOnDevice();
        failure = "failed";
      } else if (failure === "network") {
        networkErrors++;
      } else if (failure === "mic-blocked" && refusedWhileAway()) {
        failure = "failed";
      }
      setProblem(failure);
    };

    rec.onend = () => {
      detach();
      keepInterim(Date.now());
      if (onEnded) return onEnded();
      if (!failure) scheduleStart(RESTART_DELAY_MS);
      else if (!needsUser(failure)) retryLater();
      // The retry above stands if there turns out to be nothing to switch to.
      if (failure === "network") void switchToOnDevice();
    };

    try {
      rec.start();
    } catch (e) {
      console.warn("Could not start recognition", e);
      if (local) giveUpOnDevice();
      setProblem("failed");
      retryLater();
      return;
    }
    recognition = rec;
    stallWatch.reset();
    awaitingAudio = true;
    watchStart();
  }

  /** Drops the running recognizer at once. */
  function abort(heardUntilMs: number) {
    const old = detach();
    try {
      old?.abort();
    } catch (e) {
      console.warn("Error aborting recognition", e);
    }
    keepInterim(heardUntilMs);
  }

  /** Stops the running recognizer and resolves once it has delivered its last words. */
  function finishRecognition(): Promise<void> {
    clearTimeout(nextStart);
    const rec = recognition;
    if (!rec) return Promise.resolve();
    stopAwaitingAudio(); // it is being stopped, so it mustn't be replaced
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timeout);
        onEnded = null;
        resolve();
      };
      const giveUp = () => {
        abort(Date.now());
        done();
      };
      const timeout = setTimeout(giveUp, LAST_WORDS_TIMEOUT_MS);
      onEnded = done;
      try {
        rec.stop();
      } catch (e) {
        console.warn("Error stopping recognition", e);
        giveUp();
      }
    });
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
          console.warn("Failed to save the transcript", e);
        }
      }
      onFlush();
    });
    return flushing;
  }

  // Stopping and changing language take a moment each; they happen one after another.
  let transitions: Promise<void> = Promise.resolve();
  function transition(change: () => Promise<void>): Promise<void> {
    transitions = transitions.then(change).catch((e: unknown) => console.warn("Speech recognition didn't change cleanly", e));
    return transitions;
  }

  let stopping: Promise<void> | null = null;
  const stop = () =>
    (stopping ??= transition(async () => {
      clearInterval(flushIntervalId);
      void flush(); // what is final already, without waiting for the recognizer
      held = true;
      endOutage(Date.now());
      clearTimeout(serverRetry);
      stopWatchingPermission();
      await finishRecognition();
      stopped = true;
      await flush();
    }));

  const changeLanguage = (lang: LiveLanguage) =>
    transition(async () => {
      if (stopped) return;
      held = true;
      endOutage(Date.now());
      // The last words belong to the previous language.
      await finishRecognition();
      await flush();
      currentLanguage = lang;
      serverHeard = useDefaultRegion = false;
      backToServer(); // each language has its own pack, or none
      clearProblem();
      held = false;
      start();
      void switchToOnDevice(); // still offline: no event will say so again
    });

  const setMuted = (next: boolean) => {
    muted = next; // at once, so nothing starts a recognizer in the meantime
    if (next) endOutage(Date.now());
    return transition(async () => {
      if (stopped) return;
      held = true;
      // `next`, not `muted`: after a quick unmute the old recognizer must still be
      // replaced, as only a new one reopens the meter.
      if (next) {
        await finishRecognition();
        await flush();
        clearProblem(); // nothing is wrong with listening that isn't meant to happen
      }
      held = false;
      if (!muted && !recognition) {
        failures = 0;
        start();
      }
    });
  };

  const retry = () => {
    if (held || stopped || recognition) return;
    failures = 0;
    start();
  };

  const disconnected = () => {
    offline = true;
    void switchToOnDevice();
  };

  const reconnected = () => {
    offline = false;
    if (!onDevice) {
      backToServer();
      retry();
      return;
    }
    void returnToServer();
  };

  const restart = (heardUntilMs: number) => {
    if (held || stopped) return;
    endOutage(heardUntilMs); // the sleep is reported on its own
    abort(heardUntilMs);
    failures = 0;
    start();
  };

  const pageVisible = (visible: boolean) => {
    if (visible && hidden) shownAt = Date.now();
    hidden = !visible;
    if (visible) retry();
  };

  const micSample = (speech: boolean) => {
    // Nothing to judge while no recognizer is meant to be delivering results.
    if (held || stopped || !recognition) return;
    const now = Date.now();
    const stalledSince = stallWatch.sample(speech, now);
    if (stalledSince === null) return;
    console.warn("Speech recognition stopped responding; replacing it.");
    abort(stalledSince);
    // Not at once: a recognizer started right after a hung one often hangs too.
    const delayMs = retryLater();
    // An outage already covers this stretch.
    if (lostSince === null) onStall?.(stalledSince, now + delayMs);
    countHang();
  };

  const stopWatchingPermission = watchMicPermission((granted) => {
    micAllowed = granted;
    watchStart();
  });

  // boot the recognition + periodic flusher immediately
  start();
  const flushIntervalId = window.setInterval(() => void flush(), FLUSH_INTERVAL_MS);

  return { stop, changeLanguage, setMuted, flush, retry, disconnected, reconnected, restart, pageVisible, micSample };
}
