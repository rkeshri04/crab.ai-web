import { useLayoutEffect, useRef, type FormEvent } from "react";
import { ArrowUp } from "lucide-react";
import { AiMarkdown } from "@/components/chat/AiMarkdown";
import { Button } from "@/components/ui/button";
import { isSendKey } from "@/lib/chat/chats";
import { cn } from "@/lib/utils";
import { SUMMARIZE_PROMPT, type ChatMessage } from "@/lib/validation";

/** This close to the bottom still counts as being there. */
const BOTTOM_SLACK = 40;

interface AIAssistantProps {
  chatHistory: ChatMessage[];
  /** The conversation isn't known (still loading, or it couldn't be read), so nothing can be asked yet. */
  loading?: boolean;
  /** Why it couldn't be read, shown with a button to try again. */
  loadError?: string | null;
  reloading?: boolean;
  onReload?: () => void;
  aiLoading: boolean;
  aiError: string | null;
  chatInput: string;
  setChatInput: (v: string) => void;
  handleSend: (msg: string, action?: "summarize") => void;
}

export function AIAssistant({
  chatHistory,
  loading,
  loadError,
  reloading,
  onReload,
  aiLoading,
  aiError,
  chatInput,
  setChatInput,
  handleSend,
}: AIAssistantProps) {
  const input = useRef<HTMLTextAreaElement>(null);
  const typed = chatInput.trim();
  const busy = loading || aiLoading;

  const scroller = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const lastTop = useRef(0);
  const count = useRef(chatHistory.length);
  const opened = useRef(false);

  // The view follows new text from the bottom, so reading further up isn't disturbed.
  useLayoutEffect(() => {
    // A question just asked is always brought into view.
    if (chatHistory.length > count.current) following.current = true;
    count.current = chatHistory.length;
    const box = scroller.current;
    if (!box || !following.current) return;
    // A saved conversation opens at its end; after that the CSS makes it glide.
    box.scrollTo({ top: box.scrollHeight, behavior: opened.current ? "auto" : "instant" });
    opened.current = !loading;
  });

  // "Try again" goes once it has worked; its focus moves on to the text box.
  const retried = useRef(false);
  useLayoutEffect(() => {
    if (loading || !retried.current) return;
    retried.current = false;
    if (document.activeElement === document.body) input.current?.focus({ preventScroll: true });
  }, [loading]);

  // The box grows with the text, up to its maximum height.
  useLayoutEffect(() => {
    const box = input.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${box.scrollHeight}px`;
  }, [chatInput]);

  const send = (event?: FormEvent) => {
    event?.preventDefault();
    if (!typed || aiLoading) return;
    // The button that was clicked is about to be hidden.
    input.current?.focus();
    handleSend(typed);
  };

  return (
    <div className="flex h-full min-h-0 flex-col rounded-xl bg-card wide-page:rounded-none">
      <div
        ref={scroller}
        data-assistant-scroll
        className="min-h-0 flex-1 px-3 pt-3 pb-2 wide-page:px-6 wide-page:pt-6 overflow-y-auto scroll-smooth motion-reduce:scroll-auto"
        onScroll={(event) => {
          const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
          // Only scrolling up lets go: on the way down, a glide is still short of the bottom.
          if (scrollHeight - scrollTop - clientHeight < BOTTOM_SLACK) following.current = true;
          else if (scrollTop < lastTop.current) following.current = false;
          lastTop.current = scrollTop;
        }}
      >
        <div className={cn("space-y-4", loadError && "h-full")}>
          {!loading && chatHistory.length === 0 && (
            <div className="text-muted-foreground text-center">
              No conversation yet. Ask a question!
            </div>
          )}

          {loadError && (
            <div role="alert" className="flex min-h-full flex-col items-center justify-center gap-3 text-center text-sm text-destructive">
              {loadError}
              <Button
                variant="outline"
                size="sm"
                busy={reloading}
                onClick={() => {
                  retried.current = true;
                  onReload?.();
                }}
              >
                Try again
              </Button>
            </div>
          )}

          {chatHistory.map((msg, i) => (
            <div
              key={i}
              className={msg.role === "user" ? "text-right" : "text-left"}
            >
              {msg.role === "user" ? (
                <div className="inline-block whitespace-pre-wrap break-words text-left bg-primary text-primary-foreground rounded-lg px-3 py-2">
                  {msg.message}
                </div>
              ) : (
                <div className="inline-block rounded-lg border border-border bg-card text-foreground px-4 py-3 text-sm leading-relaxed space-y-2 [&_h3]:text-base [&_h3]:font-bold [&_h4]:font-semibold [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1 [&_strong]:font-semibold">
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

      <div className="px-3 pb-3 pt-2 flex flex-col gap-3">
        <form onSubmit={send} className="flex items-end gap-2 rounded-xl border border-input bg-background p-1.5 focus-within:ring-2 focus-within:ring-ring">
          <textarea
            ref={input}
            rows={1}
            // 16px on phones: iOS zooms into anything smaller.
            className="max-h-40 min-w-0 flex-1 resize-none overflow-y-auto bg-transparent px-2 py-1.5 text-base text-foreground outline-none placeholder:text-muted-foreground md:text-sm"
            aria-label="Ask about this transcript"
            placeholder="Ask about this..."
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
            onKeyDown={(e) => {
              const { key, shiftKey, keyCode, nativeEvent } = e;
              if (!isSendKey({ key, shiftKey, keyCode, isComposing: nativeEvent.isComposing })) return;
              e.preventDefault();
              send();
            }}
            readOnly={aiLoading}
            // Anything typed here would be lost when the page arrives.
            disabled={loading}
          />
          {/* Keeps its place while hidden, so the text doesn't rewrap when it appears. */}
          <Button
            type="submit"
            size="icon"
            aria-label="Send"
            disabled={busy}
            className={cn("h-8 w-8 shrink-0 rounded-full transition-all", typed ? "scale-100 opacity-100" : "invisible scale-75 opacity-0")}
          >
            <ArrowUp aria-hidden />
          </Button>
        </form>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            className="flex-1 px-2"
            onClick={() => void handleSend(SUMMARIZE_PROMPT, "summarize")}
            disabled={busy}
          >
            Summarize
          </Button>
          <Button
            variant="secondary"
            className="flex-1 px-2"
            onClick={() => void handleSend("List action items from this transcript")}
            disabled={busy}
          >
            Action Items
          </Button>
          <Button
            variant="secondary"
            className="flex-1 px-2"
            onClick={() => void handleSend("Clean up the transcript text")}
            disabled={busy}
          >
            Clean Text
          </Button>
        </div>
      </div>
    </div>
  );
}
