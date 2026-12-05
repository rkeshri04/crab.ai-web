import { RecordingMeta } from "./RecordingMeta";
import { TranscriptContent } from "./TranscriptContent";
import { AIAssistant } from "./AIAssistant";
import type { ChatMessage } from "@/lib/validation";

export interface RecordingDetailViewProps {
  recording: { title: string; language: string; date: string; time: string; duration: string };
  transcript: string;
  loading: boolean;
  chatHistory: ChatMessage[];
  aiLoading: boolean;
  aiError: string | null;
  chatInput: string;
  setChatInput: (v: string) => void;
  handleSend: (msg: string, action?: "summarize") => void;
}

/** The recording detail screen: transcript card on the left, AI assistant on the right. */
export function RecordingDetailView({ recording, transcript, loading, ...chat }: RecordingDetailViewProps) {
  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto">
      <div className="flex flex-col md:flex-row gap-8">
        <div className="flex-1 min-w-0">
          <div className="bg-card rounded-xl border border-border shadow-sm h-full flex flex-col min-h-[90vh] max-h-[90vh]">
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
        <div className="w-full md:w-[350px] flex-shrink-0">
          <AIAssistant {...chat} />
        </div>
      </div>
    </div>
  );
}
