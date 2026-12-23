import { useState, useEffect, useRef } from "react";
import type { LiveActivityPlugin } from "@nextshell/live-activity/web";
import type { SpeechPlugin } from "@nextshell/speech/web";
import { usePlugin } from "@nextshell/web";
import { ActionError } from "@/lib/recording/actionError";
import type { RecordingGap } from "@/lib/recording/gap";
import type { LiveLanguage, SpeechProblem } from "@/lib/recording/handleLiveTranscribe";
import { startRecorder, type Recorder, type ResumePoint } from "@/lib/recording/recorder";
import type { ScreenAwakeStatus } from "@/lib/recording/screenWakeLock";
import { createLevelFeed } from "@/lib/recording/levelFeed";
import { elapsedSeconds } from "@/lib/recording/transcriptBuffer";
import { MIN_CATCH_UP_CHARS } from "@/lib/recording/catchUp";
import { useCatchUp } from "@/lib/recording/useCatchUp";
import { useLeaveGuard } from "@/lib/recording/useLeaveGuard";
import { CATCH_UP_MINUTES, type CatchUpMinutes, type FinalChunk } from "@/lib/validation";
import { CatchUpButton, CatchUpCard, CatchUpPill } from "@/components/recordings/CatchUpCard";
import { RecordingControls } from "@/components/recordings/RecordingControls";
import { RecordingHeader, type RecordingState } from "@/components/recordings/RecordingHeader";
import { RecordingProblems } from "@/components/recordings/RecordingProblems";
import { TranscriptArea } from "@/components/recordings/TranscriptArea";
import { StopRecordingDialog } from "@/components/recordings/StopRecordingDialog";
import { LeaveRecordingDialog } from "@/components/recordings/LeaveRecordingDialog";
import { RecordingStatus } from "@/components/recordings/RecordingStatus";

interface RecordingSessionProps {
  title: string;
  language: string;
  recordingId: string;
  /** Set when continuing an unfinished recording. */
  resume?: ResumePoint;
  /** The iOS app transcribes, instead of the browser. */
  inApp?: boolean;
  /** Leaves the screen after a successful Stop & Save. */
  onSaved: () => void;
  /** Leaves the screen without saving: the user abandons the recording. */
  onExit: () => void;
  /** Stores chunks during the recording (the appendChunks Server Action). Must be a stable function. */
  onUpload: (recordingId: string, chunks: FinalChunk[]) => Promise<void>;
  /** Stores marked moments (the addMarks Server Action). Must be a stable function. */
  onUploadMarks: (recordingId: string, marks: number[]) => Promise<void>;
  /** Marks the recording as active (the heartbeatRecording Server Action). Must be a stable function. */
  onHeartbeat: (recordingId: string) => Promise<string>;
  /**
   * Saves the recording on Stop & Save (the finalizeRecording Server Action).
   * Throws on failure; the user can then retry.
   */
  onSave: (input: { recordingId: string; seconds: number; chunks: FinalChunk[] }) => Promise<void>;
}

/** Where Stop & Save stands. */
type Saving = { phase: "no" } | { phase: "running" } | { phase: "failed"; error: string };

export function RecordingSession({ title, language, recordingId, resume, inApp = false, onSaved, onExit, onUpload, onUploadMarks, onHeartbeat, onSave }: RecordingSessionProps) {
  const [seconds, setSeconds] = useState(resume?.seconds ?? 0);
  const [transcript, setTranscript] = useState({ final: resume?.transcript ?? "", interim: "" });
  const [saving, setSaving] = useState<Saving>({ phase: "no" });
  const [showConfirm, setShowConfirm] = useState(false);
  const [currentLanguage, setCurrentLanguage] = useState<LiveLanguage>(language as LiveLanguage);
  const [screenAwake, setScreenAwake] = useState<ScreenAwakeStatus>("pending");
  const [gaps, setGaps] = useState<RecordingGap[]>([]);
  const [speechProblem, setSpeechProblem] = useState<SpeechProblem | "unsupported" | null>(null);
  const [noLocalCopy, setNoLocalCopy] = useState(false);
  const [onDevice, setOnDevice] = useState(false);
  const [muted, setMuted] = useState(false);
  const [levels] = useState(createLevelFeed);
  const leaveGuard = useLeaveGuard();
  const speech = usePlugin<SpeechPlugin>("speech");
  const liveActivity = usePlugin<LiveActivityPlugin>("live-activity");

  // Read from the clock, not counted: timers pause during sleep and slow down in
  // hidden tabs, and transcript times follow the clock too.
  const [startMs] = useState(() => Date.now() - (resume?.seconds ?? 0) * 1000);
  const stopped = saving.phase !== "no";
  const idle = stopped || speechProblem === "unsupported"; // nothing is being recorded
  useEffect(() => {
    if (idle) return;
    const interval = setInterval(() => setSeconds(elapsedSeconds(startMs, Date.now())), 1000);
    return () => clearInterval(interval);
  }, [startMs, idle]);

  // Starts the recorder once; a language change reuses it. React Strict Mode
  // (dev) unmounts and remounts once on start, so the stop is deferred a tick and
  // that remount keeps the recorder instead of starting a second one.
  const recorderRef = useRef<Recorder | null>(null);
  const pendingStopRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (pendingStopRef.current !== null) {
      clearTimeout(pendingStopRef.current);
      pendingStopRef.current = null;
    } else {
      recorderRef.current = startRecorder({
        app: inApp && speech ? { speech, liveActivity, title, onMuted: setMuted, onStopPressed: () => setShowConfirm(true) } : undefined,
        recordingId,
        language: language as LiveLanguage,
        resume,
        upload: (chunks) => onUpload(recordingId, chunks),
        uploadMarks: (marks) => onUploadMarks(recordingId, marks),
        heartbeat: () => onHeartbeat(recordingId),
        onTextUpdate: (final, interim) => setTranscript({ final, interim }),
        onScreenAwake: setScreenAwake,
        onGap: (gap) => setGaps((earlier) => [...earlier, gap]),
        onSpeechProblem: setSpeechProblem,
        onOnDevice: setOnDevice,
        onMicLevel: levels.push,
        onLocalCopy: (kept) => setNoLocalCopy(!kept),
      });
    }

    return () => {
      const recorder = recorderRef.current;
      pendingStopRef.current = setTimeout(() => {
        pendingStopRef.current = null;
        recorderRef.current = null;
        void recorder?.stop();
      }, 0);
    };
  }, [recordingId, title, language, resume, inApp, speech, liveActivity, onUpload, onUploadMarks, onHeartbeat, levels]);

  const { catchUp, ask, close: closeCatchUp } = useCatchUp(recordingId, async () => recorderRef.current?.sendLatest());
  /** The card has been open, so the phone's button takes the focus back when it returns. */
  const [caughtUp, setCaughtUp] = useState(false);
  const catchUpButton = useRef<HTMLButtonElement>(null);
  const catchMeUp = (minutes: CatchUpMinutes) => {
    setCaughtUp(true);
    void ask(minutes, seconds);
  };
  const dismissCatchUp = () => {
    closeCatchUp();
    catchUpButton.current?.focus(); // does nothing on a phone, where this one is hidden
  };

  async function save() {
    const recorder = recorderRef.current;
    if (!recorder) return;
    closeCatchUp();
    setSaving({ phase: "running" });
    try {
      await recorder.save((chunks, duration) => onSave({ recordingId, seconds: duration, chunks }));
      onSaved();
    } catch (err) {
      console.error("Failed to save the recording", err);
      const error = err instanceof ActionError ? err.message : "Couldn't reach the server. Check your connection.";
      setSaving({ phase: "failed", error });
    }
  }

  // Stopping for good is confirmed once; retrying a failed save isn't.
  const handleStopClick = () => {
    if (stopped) void save();
    else setShowConfirm(true);
  };

  const handleConfirmStop = async () => {
    setShowConfirm(false);
    await save();
  };

  const handleCancelStop = () => {
    setShowConfirm(false);
  };

  const handleLanguageChange = async (lang: string) => {
    const casted = lang as LiveLanguage;
    setCurrentLanguage(casted);
    await recorderRef.current?.changeLanguage(casted);
  };

  const toggleMute = () => {
    recorderRef.current?.setMuted(!muted);
    setMuted(!muted);
  };

  const canCatchUp = !idle && transcript.final.length >= MIN_CATCH_UP_CHARS;

  const state: RecordingState =
    saving.phase === "running"
      ? "saving"
      : saving.phase === "failed"
        ? "unsaved"
        : speechProblem === "unsupported"
          ? "unsupported"
          : muted
            ? "muted"
            : speechProblem
              ? "not-listening"
              : "recording";

  return (
    <div className="h-dvh flex flex-col">
      <RecordingHeader
        title={title}
        language={currentLanguage}
        seconds={seconds}
        state={state}
        onStopClick={handleStopClick}
        onLanguageChange={handleLanguageChange}
      />
      <div className="flex-1 min-h-0 flex flex-col dotted-background">
        <RecordingStatus screen={idle ? null : screenAwake} onDevice={onDevice && !idle && !muted} gaps={gaps} onDismissGaps={() => setGaps([])}>
          <RecordingProblems
            speech={stopped || muted ? null : speechProblem}
            noLocalCopy={noLocalCopy}
            saveError={saving.phase === "failed" ? saving.error : null}
            onRetryListening={() => recorderRef.current?.retryListening()}
            onExit={onExit}
          />
        </RecordingStatus>
        <TranscriptArea
          final={transcript.final}
          interim={transcript.interim}
          muted={state === "muted"}
          action={canCatchUp && !catchUp && <CatchUpPill autoFocus={caughtUp} onClick={() => catchMeUp(CATCH_UP_MINUTES[0])} />}
        />
        {catchUp && <CatchUpCard catchUp={catchUp} onAsk={catchMeUp} onClose={dismissCatchUp} />}
        <RecordingControls
          levels={levels}
          listening={state === "recording"}
          muted={muted}
          disabled={idle}
          onToggleMute={toggleMute}
          onMark={() => recorderRef.current?.mark()}
          action={
            canCatchUp && (
              <CatchUpButton ref={catchUpButton} open={catchUp !== null} onClick={catchUp ? dismissCatchUp : () => catchMeUp(CATCH_UP_MINUTES[0])} />
            )
          }
        />
        <StopRecordingDialog
          open={showConfirm}
          onOpenChange={setShowConfirm}
          onCancel={handleCancelStop}
          onConfirm={handleConfirmStop}
          isStopping={saving.phase === "running"}
        />
        <LeaveRecordingDialog open={leaveGuard.leaveRequested} noLocalCopy={noLocalCopy} onStay={leaveGuard.stay} onLeave={onExit} />
      </div>
    </div>
  );
}
