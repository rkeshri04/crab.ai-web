import { useState, useEffect, useRef } from "react";
import type { LiveLanguage } from "@/lib/recording/handleLiveTranscribe";
import { startRecorder, type Recorder, type ResumePoint } from "@/lib/recording/recorder";
import { useLeaveGuard } from "@/lib/recording/useLeaveGuard";
import type { FinalChunk } from "@/lib/validation";
import { Waveform } from "@/components/recordings/Waveform";
import { RecordingHeader } from "@/components/recordings/RecordingHeader";
import { TranscriptArea } from "@/components/recordings/TranscriptArea";
import { StopRecordingDialog } from "@/components/recordings/StopRecordingDialog";
import { LeaveRecordingDialog } from "@/components/recordings/LeaveRecordingDialog";

interface RecordingSessionProps {
  title: string;
  language: string;
  recordingId: string;
  /** Set when continuing an unfinished recording. */
  resume?: ResumePoint;
  /** Leaves the screen: after a successful save, or when the user abandons the recording. */
  onExit: () => void;
  /** Stores chunks during the recording (the appendChunks Server Action). Must be a stable function. */
  onUpload: (recordingId: string, chunks: FinalChunk[]) => Promise<void>;
  /** Marks the recording as active (the heartbeatRecording Server Action). Must be a stable function. */
  onHeartbeat: (recordingId: string) => Promise<string>;
  /**
   * Saves the recording on Stop & Save (the finalizeRecording Server Action).
   * Throws on failure, which re-enables the button.
   */
  onSave: (input: { recordingId: string; seconds: number; chunks: FinalChunk[] }) => Promise<void>;
}

export function RecordingSession({ title, language, recordingId, resume, onExit, onUpload, onHeartbeat, onSave }: RecordingSessionProps) {
  const [seconds, setSeconds] = useState(resume?.seconds ?? 0);
  const [transcript, setTranscript] = useState(resume?.transcript ?? "");
  const [isStopping, setIsStopping] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [currentLanguage, setCurrentLanguage] = useState<LiveLanguage>(language as LiveLanguage);
  const leaveGuard = useLeaveGuard();

  useEffect(() => {
    const interval = setInterval(() => {
      setSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, []);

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
        recordingId,
        language: language as LiveLanguage,
        resume,
        upload: (chunks) => onUpload(recordingId, chunks),
        heartbeat: () => onHeartbeat(recordingId),
        onTextUpdate: setTranscript,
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
  }, [recordingId, language, resume, onUpload, onHeartbeat]);

  async function save() {
    const recorder = recorderRef.current;
    if (!recorder) return;
    setIsStopping(true);
    try {
      await recorder.save((chunks) => onSave({ recordingId, seconds, chunks }));
      onExit();
    } catch (err) {
      console.error("Failed to save the recording", err);
      setIsStopping(false);
    }
  }

  const handleStopClick = () => {
    setShowConfirm(true);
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

  return (
    <div className="h-screen flex flex-col">
      <RecordingHeader
        title={title}
        language={currentLanguage}
        seconds={seconds}
        isStopping={isStopping}
        onStopClick={handleStopClick}
        onLanguageChange={handleLanguageChange}
      />
      <div className="flex-1 flex flex-col dotted-background">
        <TranscriptArea transcript={transcript} />
        <div className="pb-12 flex justify-center">
          <div className="bg-card rounded-full px-8 py-4 shadow-lg border border-border">
            <Waveform isActive={true} />
          </div>
        </div>
        <StopRecordingDialog
          open={showConfirm}
          onOpenChange={setShowConfirm}
          onCancel={handleCancelStop}
          onConfirm={handleConfirmStop}
          isStopping={isStopping}
        />
        <LeaveRecordingDialog open={leaveGuard.leaveRequested} onStay={leaveGuard.stay} onLeave={onExit} />
      </div>
    </div>
  );
}
