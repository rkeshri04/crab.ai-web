import type { ReactNode } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { SpeechProblem } from "@/lib/recording/handleLiveTranscribe";

const SPEECH_TEXT: Record<SpeechProblem | "unsupported", { title: string; advice: string }> = {
  "mic-blocked": {
    title: "Microphone access is blocked",
    advice: "Allow the microphone for this site in your browser's settings (Safari also needs Dictation turned on), then try again.",
  },
  "no-microphone": { title: "No microphone found", advice: "Connect or enable a microphone. Trying again automatically." },
  network: { title: "Speech recognition can't connect", advice: "Check your internet connection. Trying again automatically." },
  language: { title: "This language isn't available", advice: "Your browser can't transcribe it. Choose another language." },
  failed: { title: "Speech recognition stopped working", advice: "Trying again automatically." },
  "app-mic-blocked": { title: "Microphone access is off", advice: "Allow the microphone for Crab.ai in your iPhone's Settings, then try again." },
  interrupted: { title: "Something else is using the microphone", advice: "Recording carries on after the call, or when the other app is done." },
  downloading: { title: "Downloading this language", advice: "Transcription starts as soon as it's done." },
  unsupported: { title: "This browser can't transcribe speech", advice: "Use a recent version of Chrome, Edge or Safari." },
};

function Problem({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <Alert variant="destructive" className="bg-card">
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="flex flex-wrap items-end justify-between gap-3">
        <p>{children}</p>
        {action}
      </AlertDescription>
    </Alert>
  );
}

interface RecordingProblemsProps {
  /** Why nothing is being transcribed. Pass null once the recording has stopped. */
  speech: SpeechProblem | "unsupported" | null;
  /** Text isn't being kept on this device. */
  noLocalCopy: boolean;
  /** Why Stop & Save failed. */
  saveError: string | null;
  onRetryListening: () => void;
  onExit: () => void;
}

/** Everything that puts the recording at risk, said where the user will see it. */
export function RecordingProblems({ speech, noLocalCopy, saveError, onRetryListening, onExit }: RecordingProblemsProps) {
  const button = (label: string, onClick: () => void) => (
    <Button variant="outline" size="sm" onClick={onClick}>
      {label}
    </Button>
  );

  return (
    <>
      {saveError && (
        <Problem title="The recording isn't saved yet">
          {saveError} Recording has stopped and your transcript is kept. Keep this tab open and retry.
        </Problem>
      )}
      {speech && (
        <Problem
          title={SPEECH_TEXT[speech].title}
          action={
            speech === "unsupported"
              ? button("Back to dashboard", onExit)
              : speech !== "language" && speech !== "downloading" && button("Try again", onRetryListening)
          }
        >
          Nothing is being transcribed. {SPEECH_TEXT[speech].advice}
        </Problem>
      )}
      {noLocalCopy && (
        <Problem title="Can't keep a copy on this device">
          Text is still uploaded while you&apos;re online. Keep this tab open until you&apos;ve saved.
        </Problem>
      )}
    </>
  );
}
