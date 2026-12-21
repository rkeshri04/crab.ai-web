import { useId, useImperativeHandle, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type Ref } from "react";
import { ArrowUp, AtSign, Square } from "lucide-react";
import { MentionChips } from "@/components/chat/MentionChips";
import { MentionMenu } from "@/components/chat/MentionMenu";
import { useMentionMenu } from "@/components/chat/useMentionMenu";
import { Button } from "@/components/ui/button";
import { useSubmit } from "@/hooks/use-submit";
import { isSendKey } from "@/lib/chat/chats";
import { describeMentions, mentionKey, type MentionCatalog } from "@/lib/chat/mentions";
import { cn } from "@/lib/utils";
import { MAX_AI_MESSAGE_CHARS, type StoredMention } from "@/lib/validation";

/** The counter shows from this close to the limit. */
const COUNTER_FROM = MAX_AI_MESSAGE_CHARS - 200;

export interface ChatComposerHandle {
  focus: () => void;
}

interface ChatComposerProps {
  placeholder: string;
  /** What "@" offers. */
  catalog: MentionCatalog;
  /** The mentions to start with: a follow-up keeps those of the question before. */
  initialMentions?: StoredMention[];
  /** Says under the box how much the question covers. */
  showScope?: boolean;
  /** Sends the question. Resolves with the error to show, or null, which empties the box. */
  onSend: (message: string, mentions: StoredMention[]) => Promise<string | null>;
  /** While an answer is written, Send is Stop. */
  answering?: boolean;
  /** The stopped answer is being saved. */
  stopping?: boolean;
  onStop?: () => void;
  disabled?: boolean;
  autoFocus?: boolean;
  ref?: Ref<ChatComposerHandle>;
}

/**
 * The box a question is typed in. It grows with the text, up to a limit. Typing
 * "@" limits the question to folders and recordings, shown as chips that stay
 * for follow-ups until removed.
 */
export function ChatComposer({
  placeholder,
  catalog,
  initialMentions = [],
  showScope,
  onSend,
  answering,
  stopping,
  onStop,
  disabled,
  autoFocus,
  ref,
}: ChatComposerProps) {
  const [message, setMessage] = useState("");
  const [mentions, setMentions] = useState(initialMentions);
  const { error, isSubmitting, submit, clearError } = useSubmit();
  const input = useRef<HTMLTextAreaElement>(null);
  const counterId = useId();
  const errorId = useId();
  const chips = describeMentions(catalog, mentions);
  const locked = disabled || isSubmitting;

  const changeMessage = (next: string) => {
    setMessage(next);
    clearError();
  };
  const changeMentions = (next: StoredMention[]) => {
    setMentions(next);
    clearError();
  };
  const menu = useMentionMenu({ input, message, onMessage: changeMessage, catalog, mentions, onMentions: changeMentions, enabled: !locked });

  useImperativeHandle(ref, () => ({ focus: () => input.current?.focus() }), []);

  useLayoutEffect(() => {
    const box = input.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${box.scrollHeight}px`;
  }, [message]);

  const length = message.trim().length;
  const tooLong = length > MAX_AI_MESSAGE_CHARS;
  const sendable = length > 0 && !tooLong && !answering && !isSubmitting && !disabled;

  const send = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!sendable) return;
    // The button that was clicked is about to be disabled or replaced.
    input.current?.focus();
    const asked = chips.map(({ type, id, name }) => ({ type, id, name }));
    if (await submit(() => onSend(message, asked))) setMessage("");
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (menu.onKeyDown(event)) return;
    const { key, shiftKey, keyCode, nativeEvent } = event;
    if (!isSendKey({ key, shiftKey, keyCode, isComposing: nativeEvent.isComposing })) return;
    event.preventDefault();
    void send();
  };

  return (
    <form onSubmit={send} className="w-full">
      <div className="relative">
        {menu.menuProps && <MentionMenu {...menu.menuProps} />}
        <div className="rounded-xl border border-input bg-card p-2 shadow-sm focus-within:ring-2 focus-within:ring-ring">
          <MentionChips
            mentions={chips}
            label="Mentioned"
            disabled={locked}
            className="max-h-24 overflow-y-auto px-1 pb-1"
            onRemove={(removed) => {
              // The button goes away with its chip.
              input.current?.focus();
              changeMentions(mentions.filter((m) => mentionKey(m) !== mentionKey(removed)));
            }}
          />
          <textarea
            ref={input}
            rows={1}
            // 16px on phones: iOS zooms into anything smaller.
            className="block max-h-48 w-full resize-none overflow-y-auto bg-transparent px-2 py-1.5 text-base text-foreground outline-none placeholder:text-muted-foreground md:text-sm"
            aria-label="Message"
            aria-invalid={tooLong}
            aria-describedby={cn(length >= COUNTER_FROM && counterId, error !== null && errorId) || undefined}
            placeholder={placeholder}
            value={message}
            // Kept as it is while being sent, so nothing typed meanwhile is thrown away.
            readOnly={isSubmitting}
            disabled={disabled}
            autoFocus={autoFocus}
            {...menu.inputProps}
            onChange={(event) => {
              changeMessage(event.target.value);
              menu.typed(event.target);
            }}
            onKeyDown={onKeyDown}
          />
          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Mention a folder or recording"
              disabled={locked}
              // Keeps the caret where it is.
              onMouseDown={(event) => event.preventDefault()}
              onClick={menu.start}
            >
              <AtSign aria-hidden />
            </Button>
            {length >= COUNTER_FROM && (
              <p id={counterId} className={cn("ml-auto text-xs", tooLong ? "text-destructive" : "text-muted-foreground")}>
                {length.toLocaleString("en-US")} / {MAX_AI_MESSAGE_CHARS.toLocaleString("en-US")} characters
              </p>
            )}
            <div className={cn(length < COUNTER_FROM && "ml-auto")}>
              {/* Keyed apart: a click on Stop must not turn into a submit when the button changes. */}
              {answering ? (
                <Button
                  key="stop"
                  type="button"
                  size="icon"
                  aria-label="Stop"
                  disabled={stopping}
                  onClick={() => {
                    input.current?.focus();
                    onStop?.();
                  }}
                >
                  <Square aria-hidden className="fill-current" />
                </Button>
              ) : (
                <Button key="send" type="submit" size="icon" aria-label="Send" disabled={!sendable}>
                  <ArrowUp aria-hidden />
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
      <p role="status" className="sr-only">
        {menu.announcement}
      </p>
      {error !== null && (
        <p id={errorId} role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
      {showScope && (
        <p className="mt-4 text-sm text-muted-foreground">Using: {mentions.length === 0 ? "all recordings" : `${mentions.length} selected`}</p>
      )}
    </form>
  );
}
