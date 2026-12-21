import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject, type SyntheticEvent } from "react";
import { mentionOptionId } from "@/components/chat/MentionMenu";
import {
  findMentionTrigger,
  insertTrigger,
  mentionKey,
  removeTrigger,
  searchMentions,
  type Edit,
  type MentionCatalog,
  type MentionItem,
} from "@/lib/chat/mentions";
import { MAX_CHAT_MENTIONS, type StoredMention } from "@/lib/validation";

interface MentionMenuOptions {
  input: RefObject<HTMLTextAreaElement | null>;
  message: string;
  onMessage: (message: string) => void;
  catalog: MentionCatalog;
  mentions: StoredMention[];
  onMentions: (mentions: StoredMention[]) => void;
  /** False while nothing can be typed. */
  enabled: boolean;
}

/** The "@" menu of a text box: when it is open, what it offers and the keys that work it. */
export function useMentionMenu({ input, message, onMessage, catalog, mentions, onMentions, enabled }: MentionMenuOptions) {
  const listId = useId();
  /** Null while text is selected. */
  const [caret, setCaret] = useState<number | null>(null);
  const [blurred, setBlurred] = useState(false);
  /** The "@" whose menu Escape closed. */
  const [dismissed, setDismissed] = useState<number | null>(null);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  /** Where the caret belongs once text changed here has been rendered. */
  const nextCaret = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (nextCaret.current === null) return;
    input.current?.setSelectionRange(nextCaret.current, nextCaret.current);
    nextCaret.current = null;
  }, [input, message]);

  const trigger = caret === null ? null : findMentionTrigger(message, caret);
  const full = mentions.length >= MAX_CHAT_MENTIONS;
  const results = trigger && !full ? searchMentions(catalog, trigger.query, mentions) : { folders: [], recordings: [] };
  const options = [...results.folders, ...results.recordings];
  const open =
    enabled &&
    !blurred &&
    trigger !== null &&
    trigger.start !== dismissed &&
    // Nothing found for several words: it is a sentence, and Enter should send it.
    (full || options.length > 0 || !/\s/.test(trigger.query));
  const active = open ? (options.find((item) => mentionKey(item) === activeKey) ?? options[0]) : undefined;

  const emptyText = full
    ? `You can mention at most ${MAX_CHAT_MENTIONS}. Remove one to add another.`
    : catalog.byKey.size === 0
      ? "There are no folders or recordings yet."
      : "No matching folders or recordings.";

  const edit = ({ text, caret }: Edit) => {
    nextCaret.current = caret;
    setCaret(caret);
    setActiveKey(null);
    onMessage(text);
  };

  const choose = (item: MentionItem) => {
    if (!trigger) return;
    onMentions([...mentions, { type: item.type, id: item.id, name: item.name }]);
    edit(removeTrigger(message, trigger));
  };

  const move = (step: number) => {
    const from = active ? options.indexOf(active) : 0;
    const next = options[(from + step + options.length) % options.length];
    if (next) setActiveKey(mentionKey(next));
  };

  return {
    /** Spread onto the text box. */
    inputProps: {
      "aria-autocomplete": "list" as const,
      "aria-controls": active ? listId : undefined,
      "aria-activedescendant": active ? mentionOptionId(listId, active) : undefined,
      onSelect: (event: SyntheticEvent<HTMLTextAreaElement>) => {
        const { selectionStart, selectionEnd } = event.currentTarget;
        const next = selectionStart === selectionEnd ? selectionStart : null;
        if (next === caret) return;
        setCaret(next);
        setActiveKey(null);
      },
      onFocus: () => setBlurred(false),
      onBlur: () => setBlurred(true),
    },
    /** Call when the user changes the text. */
    typed(box: HTMLTextAreaElement) {
      setCaret(box.selectionStart);
      setBlurred(false);
      setActiveKey(null);
      if (findMentionTrigger(box.value, box.selectionStart)?.start !== dismissed) setDismissed(null);
    },
    /** True when the menu used the key. */
    onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
      const { key, shiftKey, altKey, ctrlKey, metaKey, keyCode, nativeEvent } = event;
      // An input method (Japanese) uses these keys while composing.
      if (!open || shiftKey || altKey || ctrlKey || metaKey || nativeEvent.isComposing || keyCode === 229) return false;
      if (key === "Escape") setDismissed(trigger.start);
      else if (!active) return false;
      else if (key === "ArrowDown") move(1);
      else if (key === "ArrowUp") move(-1);
      else if (key === "Enter" || key === "Tab") choose(active);
      else return false;
      event.preventDefault();
      return true;
    },
    /** What the "@" button does: types one at the caret and opens the menu. */
    start() {
      const box = input.current;
      if (!box) return;
      box.focus();
      setBlurred(false);
      setDismissed(null);
      const { selectionStart, selectionEnd } = box;
      const typing = selectionStart === selectionEnd ? findMentionTrigger(message, selectionStart) : null;
      // Already after an "@" with nothing typed: another one would only be in the way.
      if (typing?.query === "") setCaret(selectionStart);
      else edit(insertTrigger(message, selectionStart, selectionEnd));
    },
    /** The announcement of what the menu holds; empty while it is closed. */
    announcement: !open ? "" : options.length === 0 ? emptyText : `${options.length} ${options.length === 1 ? "result" : "results"}`,
    menuProps: open ? { id: listId, results, active, emptyText, onActivate: (item: MentionItem) => setActiveKey(mentionKey(item)), onChoose: choose } : null,
  };
}
