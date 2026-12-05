// The last activity time this browser wrote to each recording it was working on.
// If the server still shows that time, nothing else has touched the recording
// since, so it can be recovered at once (for example, right after a reload).

const keyOf = (recordingId: string) => `crab:recording-activity:${recordingId}`;

// Storage can be full or blocked; recovery then just waits for the recording to go idle.
function attempt<T>(action: () => T): T | null {
  try {
    return action();
  } catch (error) {
    console.warn("Local storage isn't available.", error);
    return null;
  }
}

export const activityLog = {
  get: (recordingId: string) => attempt(() => localStorage.getItem(keyOf(recordingId))),
  set: (recordingId: string, activityAt: string) => void attempt(() => localStorage.setItem(keyOf(recordingId), activityAt)),
  remove: (recordingId: string) => void attempt(() => localStorage.removeItem(keyOf(recordingId))),
};
