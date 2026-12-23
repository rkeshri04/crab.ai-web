"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useNavigation } from "@/context/NavigationContext";
import { RecoveryContext, type RecoveryContextValue } from "@/context/RecoveryContext";
import { useUserData } from "@/context/UserDataContext";
import { startLiveSession } from "@/lib/live-session";
import { activityLog } from "@/lib/recording/activity";
import { localChunkStore, localMarkStore, localRecordingIds } from "@/lib/recording/indexedDb";
import { RECORDING_RELEASED_EVENT, withRecordingLock } from "@/lib/recording/recordingLock";
import { recoverRecordings, takeOver, type RecoveryDeps, type UnfinishedRecording } from "@/lib/recording/recovery";
import { recordingApi } from "@/lib/recording/serverApi";
import { isDashboardPath } from "@/lib/routes";
import { MAX_LOCAL_RECORDINGS } from "@/lib/validation";

/** How soon to look again while a recording is busy elsewhere. */
const BUSY_RECHECK_MS = 15_000;

const deps = {
  localRecordingIds: async () => (await localRecordingIds()).slice(0, MAX_LOCAL_RECORDINGS),
  localStore: localChunkStore,
  localMarks: localMarkStore,
  list: recordingApi.list,
  append: recordingApi.append,
  addMarks: recordingApi.addMarks,
  finalize: (recordingId, seconds, chunks) => recordingApi.finalize({ recordingId, seconds, chunks }),
  claim: recordingApi.claim,
  withLock: withRecordingLock,
  activity: activityLog,
} satisfies RecoveryDeps & Parameters<typeof takeOver>[1];

/**
 * Recovers unsaved recordings: on page load, on returning to the dashboard and
 * on reconnecting, it uploads text and marks left in this browser and lists what can be
 * resumed or finished. It stays out of the way during a live session.
 */
export function RecoveryProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { navigate } = useNavigation();
  const { refreshDashboard } = useUserData();
  const [unfinished, setUnfinished] = useState<UnfinishedRecording[]>([]);
  const [pending, setPending] = useState<{ id: string; action: "resume" | "finish" } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const live = pathname === "/recording";

  // One check at a time; a request during a check runs another one after it.
  const checking = useRef(false);
  const checkAgain = useRef(false);
  const check = useCallback(async () => {
    if (checking.current) {
      checkAgain.current = true;
      return;
    }
    checking.current = true;
    try {
      do {
        checkAgain.current = false;
        const result = await recoverRecordings(deps);
        setUnfinished(result.unfinished);
        if (result.uploaded) await refreshDashboard();
      } while (checkAgain.current);
    } catch (err) {
      console.warn("Couldn't check for unfinished recordings.", err);
    } finally {
      checking.current = false;
    }
  }, [refreshDashboard]);

  const onDashboard = isDashboardPath(pathname);
  const loaded = useRef(false);
  useEffect(() => {
    if (live || (loaded.current && !onDashboard)) return;
    loaded.current = true;
    void check();
  }, [live, onDashboard, check]);

  useEffect(() => {
    if (live) return;
    const reconnected = () => void check();
    // A recording that was just left has now sent its last text, so what the
    // dashboard read on the way here may be out of date.
    const released = () => {
      void check();
      void refreshDashboard();
    };
    window.addEventListener("online", reconnected);
    window.addEventListener(RECORDING_RELEASED_EVENT, released);
    return () => {
      window.removeEventListener("online", reconnected);
      window.removeEventListener(RECORDING_RELEASED_EVENT, released);
    };
  }, [live, check, refreshDashboard]);

  const anyBusy = unfinished.some((r) => r.busy);
  useEffect(() => {
    if (!onDashboard || !anyBusy) return;
    const interval = setInterval(() => void check(), BUSY_RECHECK_MS);
    return () => clearInterval(interval);
  }, [onDashboard, anyBusy, check]);

  const act = useCallback(
    async (recordingId: string, kind: "resume" | "finish", action: () => Promise<void>) => {
      setPending({ id: recordingId, action: kind });
      setError(null);
      try {
        await action();
      } catch (err) {
        console.error("Couldn't recover the recording", err);
        setError(err instanceof Error ? err.message : "Couldn't recover the recording.");
        void check();
      } finally {
        setPending(null);
      }
    },
    [check],
  );

  const resume = useCallback(
    (recordingId: string) =>
      act(recordingId, "resume", () =>
        takeOver(recordingId, deps, async ({ title, language, firstChunkIndex, seconds, transcript }) => {
          startLiveSession({ recordingId, title, language, resume: { firstChunkIndex, seconds, transcript } });
          navigate("/recording", { samePage: true });
          // It may have been started elsewhere since the list was read; Stop & Save looks up its folder there.
          void refreshDashboard();
        }),
      ),
    [act, navigate, refreshDashboard],
  );

  const finish = useCallback(
    (recordingId: string) =>
      act(recordingId, "finish", async () => {
        await takeOver(recordingId, deps, async ({ seconds }) => {
          await deps.finalize(recordingId, seconds, []);
          // Saved; leftover local data must not turn that into a failure.
          await localChunkStore(recordingId)
            .clear()
            .catch((err: unknown) => console.warn("Couldn't clear the local transcript.", err));
          activityLog.remove(recordingId);
        });
        setUnfinished((list) => list.filter((r) => r.id !== recordingId));
        await refreshDashboard();
      }),
    [act, refreshDashboard],
  );

  const value = useMemo<RecoveryContextValue>(
    () => ({ unfinished, pendingId: pending?.id ?? null, pendingAction: pending?.action ?? null, error, resume, finish, recheck: check }),
    [unfinished, pending, error, resume, finish, check],
  );

  return <RecoveryContext.Provider value={value}>{children}</RecoveryContext.Provider>;
}
