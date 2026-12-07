import { AiMarkdown } from "@/components/chat/AiMarkdown";
import { Button } from "@/components/ui/button";
import { SUMMARIZE_PROMPT, type ChatMessage } from "@/lib/validation";

interface AIAssistantProps {
  chatHistory: ChatMessage[];
  aiLoading: boolean;
  aiError: string | null;
  chatInput: string;
  setChatInput: (v: string) => void;
  handleSend: (msg: string, action?: "summarize") => void;
}

export function AIAssistant({
  chatHistory,
  aiLoading,
  aiError,
  chatInput,
  setChatInput,
  handleSend,
}: AIAssistantProps) {
  return (
    // As tall as the transcript card beside it (see RecordingDetailView).
    <div className="bg-card rounded-xl border border-border shadow-sm flex flex-col min-h-[calc(90vh-2.25rem)] h-full max-h-[calc(90vh-2.25rem)]">
      <div className="p-6 border-b border-border">
        <h2 className="text-xl font-semibold text-foreground mb-2 flex items-center gap-2">
          AI Assistant
        </h2>
        <div className="text-muted-foreground text-sm mb-2">
          Ask about this transcript or use quick actions below.
        </div>
      </div>

      <div className="flex-1 p-6 overflow-y-auto">
        <div className="space-y-4">
          {chatHistory.length === 0 && (
            <div className="text-muted-foreground text-center">
              No conversation yet. Ask a question!
            </div>
          )}

          {chatHistory.map((msg, i) => (
            <div
              key={i}
              className={msg.role === "user" ? "text-right" : "text-left"}
            >
              {msg.role === "user" ? (
                <div className="inline-block bg-primary text-primary-foreground rounded-lg px-3 py-2">
                  {msg.message}
                </div>
              ) : (
                <div className="inline-block bg-muted text-foreground rounded-lg px-4 py-3 text-sm leading-relaxed space-y-2 [&_h3]:text-base [&_h3]:font-bold [&_h4]:font-semibold [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1 [&_strong]:font-semibold">
                  <AiMarkdown>{msg.message}</AiMarkdown>
                </div>
              )}
            </div>
          ))}

          {aiLoading && (
            <div className="text-muted-foreground text-center">
              AI is thinking...
            </div>
          )}
          {aiError && (
            <div className="text-destructive text-center">{aiError}</div>
          )}
        </div>
      </div>

      <div className="p-6 border-t border-border flex flex-col gap-2">
        <input
          className="border rounded px-3 py-2 text-foreground bg-background mb-2"
          type="text"
          placeholder="Ask about this..."
          value={chatInput}
          onChange={(e) => setChatInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && chatInput.trim() && !aiLoading) {
              handleSend(chatInput.trim());
            }
          }}
          disabled={aiLoading}
        />
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            className="flex-1 px-2"
            onClick={() => handleSend(SUMMARIZE_PROMPT, "summarize")}
            disabled={aiLoading}
          >
            Summarize
          </Button>
          <Button
            variant="secondary"
            className="flex-1 px-2"
            onClick={() => handleSend("List action items from this transcript")}
            disabled={aiLoading}
          >
            Action Items
          </Button>
          <Button
            variant="secondary"
            className="flex-1 px-2"
            onClick={() => handleSend("Clean up the transcript text")}
            disabled={aiLoading}
          >
            Clean Text
          </Button>
        </div>
      </div>
    </div>
  );
}
