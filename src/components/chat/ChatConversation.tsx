import { useRef, type ReactNode } from "react";
import { ChatComposer, type ChatComposerHandle } from "@/components/chat/ChatComposer";
import { ChatMessages, type RenderSuggestions } from "@/components/chat/ChatMessages";
import { TranscriptPeekProvider, type LoadTranscript } from "@/components/chat/TranscriptPeekProvider";
import { NativeBack } from "@/components/layout/NativeBack";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { LiveThread } from "@/lib/chat/chat-thread";
import type { MentionCatalog } from "@/lib/chat/mentions";
import type { StoredMention } from "@/lib/validation";

interface ChatConversationProps {
  title: string;
  /** What acts on the whole chat. */
  menu?: ReactNode;
  thread: LiveThread;
  /** The user's folders and recordings, to mention and to cite. */
  catalog: MentionCatalog;
  /** The server saw an answer being written, which this tab knows nothing about. */
  pendingElsewhere?: boolean;
  /** Set while the page is still loading: nothing can be asked yet. */
  loading?: boolean;
  autoFocus?: boolean;
  onSend: (message: string, mentions: StoredMention[]) => Promise<string | null>;
  onStop: () => void;
  onRetry?: () => void;
  onCheckAgain?: () => void;
  checking?: boolean;
  renderSuggestions?: RenderSuggestions;
  /** Reads a cited lecture. Without it, citations are only names. */
  loadTranscript?: LoadTranscript;
}

interface ChatFrameProps {
  /** Null while it isn't known. */
  title: string | null;
  menu?: ReactNode;
  /** The messages, which scroll. */
  children: ReactNode;
  composer: ReactNode;
}

/** Where the parts of a saved chat go, shared with its loading screen so that nothing moves. */
export function ChatFrame({ title, menu, children, composer }: ChatFrameProps) {
  return (
    <div className="flex h-full flex-col">
      <header className="shrink-0 border-b border-border bg-background/90">
        <div className="mx-auto flex w-full max-w-3xl items-center gap-2 px-4 py-2 md:px-8 md:py-4">
          <NativeBack />
          {title === null ? (
            <div className="min-w-0 flex-1">
              <Skeleton className="h-7 w-48 max-w-full" />
            </div>
          ) : (
            <h1 className="min-w-0 flex-1 truncate text-lg font-semibold md:text-xl" title={title}>
              {title}
            </h1>
          )}
          {menu}
        </div>
      </header>

      {children}

      <div className="shrink-0">
        <div className="mx-auto w-full max-w-3xl px-4 pb-4 pt-2 md:px-8">{composer}</div>
      </div>
    </div>
  );
}

/** A saved chat: its title, its messages and the composer under them. */
export function ChatConversation({
  title,
  menu,
  thread,
  catalog,
  pendingElsewhere,
  loading,
  autoFocus,
  onSend,
  onStop,
  onRetry,
  onCheckAgain,
  checking,
  renderSuggestions,
  loadTranscript,
}: ChatConversationProps) {
  const composer = useRef<ChatComposerHandle>(null);
  const { messages, phase, draft, draftContext, error } = thread;
  const lastQuestion = messages.findLast((message) => message.role === "user");
  const answering = phase !== "settled";
  const unanswered = !answering && messages.at(-1)?.role === "user";

  const conversation = (
    <ChatFrame
      title={title}
      menu={menu}
      composer={
        <ChatComposer
          ref={composer}
          placeholder="Ask a follow-up…"
          catalog={catalog}
          initialMentions={lastQuestion?.mentions}
          onSend={onSend}
          answering={answering}
          stopping={phase === "stopping"}
          onStop={onStop}
          disabled={loading}
          autoFocus={autoFocus}
        />
      }
    >
      <ChatMessages
        messages={messages}
        draft={draft}
        draftContext={draftContext}
        catalog={catalog}
        answering={answering}
        renderSuggestions={renderSuggestions}
      >
        {unanswered && (
          <div className="space-y-2 text-sm">
            {error !== null ? (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            ) : (
              <p className="text-muted-foreground">
                {pendingElsewhere
                  ? "An answer was still being written. If it was interrupted, you can retry after a few minutes."
                  : "This question has no answer yet."}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={loading}
                onClick={() => {
                  // The button goes away while the answer is written.
                  composer.current?.focus();
                  onRetry?.();
                }}
              >
                Retry
              </Button>
              {pendingElsewhere && (
                <Button variant="ghost" size="sm" disabled={checking} onClick={onCheckAgain}>
                  Check again
                </Button>
              )}
            </div>
          </div>
        )}
      </ChatMessages>
    </ChatFrame>
  );

  return loadTranscript ? <TranscriptPeekProvider loadTranscript={loadTranscript}>{conversation}</TranscriptPeekProvider> : conversation;
}
