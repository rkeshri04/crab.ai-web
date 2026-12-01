import { useState, useEffect, useRef } from "react";
import { handleLiveTranscribe, LiveLanguage, type LiveTranscribeSession } from "@/lib/recording/handleLiveTranscribe";
import { clearLocalSession, collectChunks } from "@/lib/recording/localChunks";
import type { FinalChunk } from "@/lib/validation";
import { Waveform } from "@/components/recordings/Waveform";
import { RecordingHeader } from "@/components/recordings/RecordingHeader";
import { TranscriptArea } from "@/components/recordings/TranscriptArea";
import { StopRecordingDialog } from "@/components/recordings/StopRecordingDialog";

interface RecordingSessionProps {
  title: string;
  language: string;
  recordingId: string;
  onStop: () => void;
  /**
   * Saves the transcript on Stop & Save (the finalizeRecording Server Action).
   * Throws on failure, which re-enables the button.
   */
  onSave: (input: { recordingId: string; seconds: number; chunks: FinalChunk[] }) => Promise<void>;
}

export function RecordingSession({ title, language, recordingId, onStop, onSave }: RecordingSessionProps) {
  const [seconds, setSeconds] = useState(0);
  const [transcript, setTranscript] = useState("");
  const [isStopping, setIsStopping] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [liveSession, setLiveSession] = useState<LiveTranscribeSession | null>(null);
  const [currentLanguage, setCurrentLanguage] = useState<LiveLanguage>(language as LiveLanguage);

  useEffect(() => {
    const interval = setInterval(() => {
      setSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  // Starts live transcription once; a language change reuses the same session.
  // React Strict Mode (dev) unmounts and remounts once on start, so the stop is
  // deferred a tick and that remount keeps the session instead of starting a
  // second recognizer.
  const sessionRef = useRef<LiveTranscribeSession | null>(null);
  const pendingStopRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (pendingStopRef.current !== null) {
      clearTimeout(pendingStopRef.current);
      pendingStopRef.current = null;
    } else {
      const session = handleLiveTranscribe({
        title,
        language: language as LiveLanguage,
        callbacks: {
          onTextUpdate: (text) => setTranscript(text),
        },
      });
      sessionRef.current = session;
      if (session) {
        // Syncing with an external system (the speech recognizer) is what this effect is for.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setSessionId(session.id);
        setLiveSession(session);
      }
    }

    return () => {
      const session = sessionRef.current;
      pendingStopRef.current = setTimeout(() => {
        pendingStopRef.current = null;
        sessionRef.current = null;
        void session?.stop();
      }, 0);
    };
  }, [title, language]);

  async function handleSyncToSupabase() {
    setIsStopping(true);
    try {
      if (!sessionId || !recordingId) return;
      const chunks = await collectChunks(sessionId, liveSession);
      await onSave({ recordingId, seconds, chunks });
      await clearLocalSession(sessionId); // only after the server has the data
      onStop();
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
    await liveSession?.stop();
    await handleSyncToSupabase();
  };

  const handleCancelStop = () => {
    setShowConfirm(false);
  };

  const handleLanguageChange = async (lang: string) => {
    const casted = lang as LiveLanguage;
    setCurrentLanguage(casted);
    if (liveSession) {
      await liveSession.changeLanguage(casted);
    }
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
      </div>
    </div>
  );
}
