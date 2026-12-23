// Text the iOS app still holds for a recording whose page is gone, such as after
// iOS closed the app. It is put where recovery looks for it.

import type { SpeechPlugin } from "@nextshell/speech/web";
import type { PluginHandle } from "@nextshell/web";
import { localChunkStore } from "./indexedDb";
import { speechSessions, toChunk } from "./speechSessions";

/** Waiting text arrives in one go, so a pause this long means that was all. */
const QUIET_MS = 500;
const MAX_WAIT_MS = 10_000;

export interface WaitingText {
  /** Resolves once everything that waits has been stored. */
  settled(): Promise<void>;
  close(): void;
}

/** Stores waiting text of sessions that are over, and calls `onStored` after each batch. */
export function collectWaitingText(speech: PluginHandle<SpeechPlugin>, onStored: () => void): WaitingText {
  /** Sessions known to be over; they never start again. */
  const over = new Set<string>();
  let subscriptions: (() => void)[] = [];
  let closed = false;
  let storing = 0;
  let lastAt = 0;
  let notify: ReturnType<typeof setTimeout> | undefined;

  function unsubscribe() {
    for (const stop of subscriptions) stop();
    subscriptions = [];
  }

  /** The text of a running session belongs to the page that records. Throwing leaves it in the app. */
  async function checkOver(session: string) {
    if (over.has(session)) return;
    if ((await speech.call("getSession"))?.session === session) {
      unsubscribe(); // until this page is next shown
      throw new Error("This recording is still running.");
    }
    over.add(session);
  }

  function subscribe() {
    lastAt = Date.now();
    subscriptions = [
      speech.on("text", async (text) => {
        if (!text.isFinal) return;
        storing++;
        try {
          await checkOver(text.session);
          const owner = speechSessions.get(text.session);
          if (!owner) return console.warn("Dropped text of an unknown recording.");
          await localChunkStore(owner.recordingId).put(toChunk(owner, text));
          clearTimeout(notify);
          notify = setTimeout(onStored, QUIET_MS);
        } finally {
          storing--;
          lastAt = Date.now();
        }
      }),
      // Gaps are only shown while recording.
      speech.on("gap", ({ session }) => checkOver(session)),
    ];
  }

  async function refresh() {
    if (closed || subscriptions.length > 0 || document.visibilityState === "hidden") return;
    const running = await speech.call("getSession");
    if (!running && !closed && subscriptions.length === 0) subscribe();
  }

  const refreshInBackground = () => void refresh().catch((error: unknown) => console.warn("Couldn't ask the app for waiting text.", error));
  document.addEventListener("visibilitychange", refreshInBackground);
  refreshInBackground();

  return {
    async settled() {
      await refresh();
      const giveUpAt = Date.now() + MAX_WAIT_MS;
      while ((storing > 0 || Date.now() - lastAt < QUIET_MS) && Date.now() < giveUpAt) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    },
    close() {
      closed = true;
      clearTimeout(notify);
      document.removeEventListener("visibilitychange", refreshInBackground);
      unsubscribe();
    },
  };
}
