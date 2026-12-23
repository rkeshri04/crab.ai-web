import { createContext, useContext } from "react";
import type { SpeechPlugin } from "@nextshell/speech/web";
import type { PluginHandle } from "@nextshell/web";
import type { UnfinishedRecording } from "@/lib/recording/recovery";

/** Recordings that weren't saved. Provided by src/components/data/RecoveryProvider.tsx. */
export interface RecoveryContextValue {
  unfinished: UnfinishedRecording[];
  /** The recording being resumed or finished, if any. */
  pendingId: string | null;
  /** What is being done to it, so only that button shows it is working. */
  pendingAction: "resume" | "finish" | null;
  /** Why the last resume or finish failed. */
  error: string | null;
  /** Continues recording, on the live session screen. */
  resume: (recordingId: string) => Promise<void>;
  /**
   * On a page that has lost its live session: rejoins the recording the iOS app is still making, if there is one.
   * Resolves with whether it did. `speech` comes from the caller, which may know it before this context does.
   */
  rejoin: (speech: PluginHandle<SpeechPlugin> | null) => Promise<boolean>;
  /** Saves the recording as it is. */
  finish: (recordingId: string) => Promise<void>;
  /** Checks again, after a change to which recordings can be recovered. */
  recheck: () => Promise<void>;
}

export const RecoveryContext = createContext<RecoveryContextValue | undefined>(undefined);

export function useRecovery() {
  const ctx = useContext(RecoveryContext);
  if (!ctx) throw new Error("useRecovery must be used within a RecoveryProvider");
  return ctx;
}
