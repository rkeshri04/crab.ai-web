import type { ReactNode } from "react";
import { RecordingMeta } from "./RecordingMeta";
import { TranscriptContent } from "./TranscriptContent";
import { AIAssistant } from "./AIAssistant";
import { cn } from "@/lib/utils";
import type { ChatMessage } from "@/lib/validation";

export interface RecordingDetailViewProps {
  recording: { title: string; language: string; date: string; time: string; duration: string };
  /** The way to the recording's folder, shown above it. */
  breadcrumbs: ReactNode;
  transcript: string;
  loading: boolean;
  chatHistory: ChatMessage[];
  aiLoading: boolean;
  aiError: string | null;
  chatInput: string;
  setChatInput: (v: string) => void;
  handleSend: (msg: string, action?: "summarize") => void;
}

interface RecordingFrameProps {
  breadcrumbs: ReactNode;
  /** The transcript isn't here yet. */
  loading?: boolean;
  /** What the transcript card holds. */
  children: ReactNode;
  assistant: ReactNode;
}

/** Where the parts of a recording's page go, shared with its loading screens so that nothing moves. */
export function RecordingFrame({ breadcrumbs, loading, children, assistant }: RecordingFrameProps) {
  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto [container-type:inline-size]">
      {breadcrumbs}
      {/* From 768 px the sidebar takes part of the window, so only go side by side when the content has 48rem. */}
      <div className="flex flex-col [@container_(min-width:48rem)]:flex-row gap-8">
        <div className="flex-1 min-w-0">
          {/* Side by side, match AIAssistant's height; stacked, let short transcripts hug their content. */}
          {/* A lecture's transcript usually fills the card, so while loading it is that tall: stacked, the assistant stays put. */}
          <div
            className={cn(
              "bg-card rounded-xl border border-border shadow-sm flex flex-col max-h-[calc(90vh-2.25rem)] [@container_(min-width:48rem)]:h-full [@container_(min-width:48rem)]:min-h-[calc(90vh-2.25rem)]",
              loading && "min-h-[calc(90vh-2.25rem)]",
            )}
          >
            {children}
          </div>
        </div>
        <div className="w-full [@container_(min-width:48rem)]:w-[350px] flex-shrink-0">
          {assistant}
        </div>
      </div>
    </div>
  );
}

/** The recording detail screen: transcript card beside or above the AI assistant. */
export function RecordingDetailView({ recording, breadcrumbs, transcript, loading, ...chat }: RecordingDetailViewProps) {
  return (
    <RecordingFrame breadcrumbs={breadcrumbs} loading={loading} assistant={<AIAssistant {...chat} loading={loading} />}>
      <RecordingMeta
        title={recording.title}
        language={recording.language}
        date={recording.date}
        time={recording.time}
        duration={recording.duration}
      />
      <TranscriptContent transcript={transcript} loading={loading} />
    </RecordingFrame>
  );
}
