import { useLayoutEffect, useRef, type ReactNode } from "react";
import { AiMarkdown } from "@/components/chat/AiMarkdown";
import { MentionChips } from "@/components/chat/MentionChips";
import { describeAnswerContext, type ChatThreadMessage } from "@/lib/chat/chats";
import { citationsOf } from "@/lib/chat/citations";
import { mentionKey, type MentionCatalog } from "@/lib/chat/mentions";
import { splitSuggestions, type PlannerSuggestion } from "@/lib/planner/suggestion";
import type { ChatAnswerContext } from "@/lib/validation";

/** This close to the end counts as being at the bottom. */
const BOTTOM_SLACK = 40;

// Only for the model's markdown, so that its list and heading styles don't reach what the app adds under it.
const markdownClass =
  "space-y-3 [&_h1]:text-lg [&_h1]:font-bold [&_h2]:text-base [&_h2]:font-bold [&_h3]:text-base [&_h3]:font-bold [&_h4]:font-semibold [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:space-y-1 [&_ol]:pl-5 [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-muted [&_pre]:p-3 [&_pre_code]:p-0 [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-3";

/** What to show for the items an answer offers to add to the Planner. */
export type RenderSuggestions = (suggestions: PlannerSuggestion[], context: ChatAnswerContext | null) => ReactNode;

interface AnswerProps {
  /** Its place among the messages, the same while it is written and once it is whole. */
  index: number;
  text: string;
  context: ChatAnswerContext | null | undefined;
  catalog: MentionCatalog;
  note?: string;
  /** Not given for an unfinished answer, which offers nothing yet. */
  renderSuggestions?: RenderSuggestions;
}

function Answer({ index, text, context, catalog, note, renderSuggestions }: AnswerProps) {
  const { text: shown, suggestions } = splitSuggestions(text);
  // Recordings deleted since aren't in the catalog, so their numbers stay numbers.
  const citations = citationsOf(context, (id) => {
    const recording = catalog.byKey.get(mentionKey({ type: "recording", id }));
    return recording && { title: recording.name, seconds: recording.seconds ?? 0 };
  });
  const used = context && describeAnswerContext(context);

  return (
    <div className="rounded-xl border border-border bg-card px-4 py-3 shadow-sm">
      <span className="sr-only">Answer:</span>
      <div className="space-y-3 text-sm leading-relaxed [overflow-wrap:anywhere]">
        <div className={markdownClass}>
          <AiMarkdown citations={citations} citationIds={`citation-${index}`}>{shown}</AiMarkdown>
        </div>
        {suggestions.length > 0 && renderSuggestions?.(suggestions, context ?? null)}
        {note && <p className="text-xs text-muted-foreground">{note}</p>}
        {used && (
          <p className="border-t border-border pt-2 text-xs text-muted-foreground">
            {used.summary}
            {used.hint && <span className="block">{used.hint}</span>}
          </p>
        )}
      </div>
    </div>
  );
}

interface ChatMessagesProps {
  messages: ChatThreadMessage[];
  /** An answer that isn't finished, or never was. */
  draft: string;
  draftContext?: ChatAnswerContext | null;
  /** The user's folders and recordings, which citations name. */
  catalog: MentionCatalog;
  answering: boolean;
  renderSuggestions?: RenderSuggestions;
  /** Shown after the last message. */
  children?: ReactNode;
}

/**
 * A chat's messages, scrolling above the composer. The view follows new text
 * only while it is already at the bottom, so reading further up isn't disturbed.
 */
export function ChatMessages({ messages, draft, draftContext, catalog, answering, renderSuggestions, children }: ChatMessagesProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const count = useRef(messages.length);

  useLayoutEffect(() => {
    // A question just asked is always brought into view.
    if (messages.length > count.current && messages.at(-1)?.role === "user") following.current = true;
    count.current = messages.length;
    const box = scroller.current;
    if (box && following.current) box.scrollTop = box.scrollHeight;
  });

  return (
    <div
      ref={scroller}
      data-chat-scroll
      // Focusable, so that the keyboard can scroll it.
      tabIndex={0}
      role="region"
      aria-label="Messages"
      className="relative min-h-0 flex-1 overflow-y-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      onScroll={(event) => {
        const box = event.currentTarget;
        following.current = box.scrollHeight - box.scrollTop - box.clientHeight < BOTTOM_SLACK;
      }}
    >
      <div className="mx-auto w-full max-w-3xl space-y-4 px-4 py-4 md:px-8">
        {/* Screen readers announce what is added here: an answer once it is whole, not word by word. */}
        <div role="log" aria-label="Conversation" className="space-y-4">
          {messages.map((message, i) =>
            // By position: messages are only ever added, and a re-read must not announce them again.
            message.role === "user" ? (
              <div key={i} className="flex flex-col items-end gap-1.5">
                <div className="max-w-[85%] whitespace-pre-wrap rounded-xl bg-primary px-4 py-2 text-sm text-primary-foreground [overflow-wrap:anywhere]">
                  <span className="sr-only">You: </span>
                  {message.content}
                </div>
                <MentionChips mentions={message.mentions} label="Asked about" className="max-w-[85%] justify-end" />
              </div>
            ) : (
              <Answer
                key={i}
                index={i}
                text={message.content}
                context={message.context}
                catalog={catalog}
                note={message.stopped ? "Stopped before the end." : undefined}
                renderSuggestions={renderSuggestions}
              />
            ),
          )}
        </div>
        {draft && <Answer index={messages.length} text={draft} context={draftContext} catalog={catalog} />}
        <p role="status" className="text-sm text-muted-foreground">
          {answering ? (draft ? <span className="sr-only">Writing an answer…</span> : "Thinking…") : null}
        </p>
        {children}
      </div>
    </div>
  );
}
