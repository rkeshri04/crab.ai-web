// The recording Server Actions as the recorder and recovery use them: failures throw.

import type { FinalChunk, FinalizeRecordingInput } from "@/lib/validation";
import { appendChunks, finalizeRecording } from "@/server/actions/recordings";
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
  finalize: async (input: FinalizeRecordingInput) => void (await unwrap(finalizeRecording(input))),
  heartbeat: async (recordingId: string) => (await unwrap(heartbeatRecording({ recordingId }))).activityAt,
  list: (localIds: string[]) => unwrap(listRecoverableRecordings({ localIds })),
  claim: (recordingId: string, knownActivityAt: string | null) => unwrap(claimRecording({ recordingId, knownActivityAt })),
};
