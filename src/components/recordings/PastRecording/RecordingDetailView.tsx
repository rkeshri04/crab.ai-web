import type { ReactNode } from "react";
import { RecordingMeta } from "./RecordingMeta";
import { TranscriptContent } from "./TranscriptContent";
import { AIAssistant } from "./AIAssistant";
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

/** The recording detail screen: transcript card beside or above the AI assistant. */
export function RecordingDetailView({ recording, breadcrumbs, transcript, loading, ...chat }: RecordingDetailViewProps) {
  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto [container-type:inline-size]">
      {breadcrumbs}
      {/* From 768 px the sidebar takes part of the window, so only go side by side when the content has 48rem. */}
      <div className="flex flex-col [@container_(min-width:48rem)]:flex-row gap-8">
        <div className="flex-1 min-w-0">
          {/* Side by side, match AIAssistant's height; stacked, let short transcripts hug their content. */}
          <div className="bg-card rounded-xl border border-border shadow-sm flex flex-col max-h-[calc(90vh-2.25rem)] [@container_(min-width:48rem)]:h-full [@container_(min-width:48rem)]:min-h-[calc(90vh-2.25rem)]">
            <RecordingMeta
              title={recording.title}
              language={recording.language}
              date={recording.date}
              time={recording.time}
              duration={recording.duration}
            />
            <TranscriptContent transcript={transcript} loading={loading} />
          </div>
        </div>
        <div className="w-full [@container_(min-width:48rem)]:w-[350px] flex-shrink-0">
          <AIAssistant {...chat} />
        </div>
      </div>
    </div>
  );
}
