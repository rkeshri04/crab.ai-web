// The recording Server Actions as the recorder and recovery use them: failures throw.

import type { FinalChunk, FinalizeRecordingInput } from "@/lib/validation";
import { addMarks, appendChunks, finalizeRecording } from "@/server/actions/recordings";
import type { ActionResult } from "@/server/actions/result";
import { claimRecording, heartbeatRecording, listRecoverableRecordings } from "@/server/actions/recovery";
import { ActionError } from "./actionError";

async function unwrap<T>(pending: Promise<ActionResult<T>>): Promise<T> {
  const result = await pending;
  if (result.error !== undefined) throw new ActionError(result.error);
  return result.data;
}

export const recordingApi = {
  append: async (recordingId: string, chunks: FinalChunk[]) => void (await unwrap(appendChunks({ recordingId, chunks }))),
  addMarks: async (recordingId: string, marks: number[]) => void (await unwrap(addMarks({ recordingId, marks }))),
  finalize: async (input: FinalizeRecordingInput) => {
    // The Planner counts "by Friday" on this clock.
    const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
    await unwrap(finalizeRecording({ ...input, timeZone }));
  },
  heartbeat: async (recordingId: string) => (await unwrap(heartbeatRecording({ recordingId }))).activityAt,
  list: (localIds: string[]) => unwrap(listRecoverableRecordings({ localIds })),
  claim: (recordingId: string, knownActivityAt: string | null) => unwrap(claimRecording({ recordingId, knownActivityAt })),
};
