// Which recordings are open in a tab of this browser, using the Web Locks API.
// The browser releases a tab's locks when it closes or crashes, so a held lock
// always means a live tab. Without the API, only the server's activity time
// protects a live recording (see recovery.ts).

/** Fired on `window` when this tab lets go of a recording. */
export const RECORDING_RELEASED_EVENT = "crab:recording-released";

const lockName = (recordingId: string) => `crab-recording:${recordingId}`;
const locks = () => (typeof navigator === "undefined" ? undefined : navigator.locks);

/** Marks the recording as open in this tab until the returned function is called. */
export function holdRecordingLock(recordingId: string): () => void {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  const finished = locks()?.request(lockName(recordingId), () => released) ?? released;
  void finished
    .then(() => window.dispatchEvent(new Event(RECORDING_RELEASED_EVENT)))
    .catch((error: unknown) => console.warn("Couldn't lock the recording.", error));
  return release;
}

/**
 * Runs `task` while holding the recording's lock, so no tab can start recording
 * it meanwhile. Returns false, without running it, if the lock is taken.
 */
export async function withRecordingLock(recordingId: string, task: () => Promise<void>): Promise<boolean> {
  const manager = locks();
  if (!manager) {
    await task();
    return true;
  }
  return manager.request(lockName(recordingId), { ifAvailable: true }, async (lock) => {
    if (!lock) return false;
    await task();
    return true;
  });
}
