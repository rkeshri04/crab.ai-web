import { useId, useImperativeHandle, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type Ref } from "react";
import { ArrowUp, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isSendKey } from "@/lib/chats";
import { useSubmit } from "@/lib/use-submit";
import { cn } from "@/lib/utils";
import { MAX_AI_MESSAGE_CHARS } from "@/lib/validation";

/** The counter shows from this close to the limit. */
const COUNTER_FROM = MAX_AI_MESSAGE_CHARS - 200;

export interface ChatComposerHandle {
  focus: () => void;
}

interface ChatComposerProps {
  placeholder: string;
  /** Sends the question. Resolves with the error to show, or null, which empties the box. */
  onSend: (message: string) => Promise<string | null>;
  /** While an answer is written, Send is Stop. */
  answering?: boolean;
  /** The stopped answer is being saved. */
  stopping?: boolean;
  onStop?: () => void;
  disabled?: boolean;
  autoFocus?: boolean;
  ref?: Ref<ChatComposerHandle>;
}

/** The box a question is typed in. It grows with the text, up to a limit. */
export function ChatComposer({ placeholder, onSend, answering, stopping, onStop, disabled, autoFocus, ref }: ChatComposerProps) {
  const [message, setMessage] = useState("");
  const { error, isSubmitting, submit, clearError } = useSubmit();
  const input = useRef<HTMLTextAreaElement>(null);
  const counterId = useId();
  const errorId = useId();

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
    if (await submit(() => onSend(message))) setMessage("");
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const { key, shiftKey, keyCode, nativeEvent } = event;
    if (!isSendKey({ key, shiftKey, keyCode, isComposing: nativeEvent.isComposing })) return;
    event.preventDefault();
    void send();
  };

  return (
    <form onSubmit={send} className="w-full">
      <div className="rounded-xl border border-input bg-card p-2 shadow-sm focus-within:ring-2 focus-within:ring-ring">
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
          onChange={(event) => {
            setMessage(event.target.value);
            clearError();
          }}
          onKeyDown={onKeyDown}
        />
        <div className="flex items-center justify-end gap-3">
          {length >= COUNTER_FROM && (
            <p id={counterId} className={cn("text-xs", tooLong ? "text-destructive" : "text-muted-foreground")}>
              {length.toLocaleString("en-US")} / {MAX_AI_MESSAGE_CHARS.toLocaleString("en-US")} characters
            </p>
          )}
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
      {error !== null && (
        <p id={errorId} role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}
