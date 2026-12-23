// Which recording each session of the iOS app's speech plugin belongs to. The
// plugin outlives the page and only knows its own sessions, so this is kept in
// localStorage, where a page that loads later finds it.

import type { FinalText, SpeechPlugin } from "@nextshell/speech/web";
import type { PluginHandle } from "@nextshell/web";
import type { FinalChunk } from "@/lib/validation";
import { elapsedSeconds } from "./transcriptBuffer";

const KEY = "crab-speech-sessions";
/** Enough for text that waited through many recordings; the oldest go first. */
const MAX_SESSIONS = 50;

export interface SpeechOwner {
  recordingId: string;
  /** The chunk index of the session's first text. */
  firstChunkIndex: number;
  /** When the session started, which its times count from. */
  sessionMs: number;
  /** When the recording would have started had it never been interrupted. */
  startMs: number;
}

type Entry = [session: string, owner: SpeechOwner];

/** Used too when storage is blocked. */
let entries: Entry[] = [];

function read(): Entry[] {
  try {
    entries = JSON.parse(localStorage.getItem(KEY) ?? "[]") as Entry[];
  } catch (error) {
    console.warn("Couldn't read the speech sessions.", error);
  }
  return entries;
}

export const speechSessions = {
  get: (session: string): SpeechOwner | undefined => read().find(([id]) => id === session)?.[1],
  set(session: string, owner: SpeechOwner) {
    entries = [...read().filter(([id]) => id !== session), [session, owner] as Entry].slice(-MAX_SESSIONS);
    try {
      localStorage.setItem(KEY, JSON.stringify(entries));
    } catch (error) {
      console.warn("Couldn't remember the speech session.", error);
    }
  },
};

/**
 * A piece of the plugin's text as a chunk. The same piece always gets the same
 * index, so receiving it twice stores it once, and the order it arrives in
 * doesn't matter.
 */
export function toChunk(owner: SpeechOwner, { index, text, start, end }: Pick<FinalText, "index" | "text" | "start" | "end">): FinalChunk {
  const secondsAt = (seconds: number) => elapsedSeconds(owner.startMs, owner.sessionMs + seconds * 1000);
  return { chunk_index: owner.firstChunkIndex + index, transcript: text, start_time: secondsAt(start), end_time: secondsAt(end) };
}

/** The recording the app is transcribing right now, maybe started by a page that is gone. */
export async function runningRecording(speech: PluginHandle<SpeechPlugin>): Promise<SpeechOwner | null> {
  const running = await speech.call("getSession");
  return (running && speechSessions.get(running.session)) ?? null;
}
