import { useRef } from "react";
import { MoreVertical, Pencil, Trash2 } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useChatActions, type ChatAction } from "@/context/ChatActionsContext";
import { cn } from "@/lib/utils";

interface ChatMenuProps {
  id: string;
  title: string;
  /** Called when something is chosen, before its dialog opens (the phone menu closes itself). */
  onChoose?: () => void;
  className?: string;
}

/**
 * The three dots of a chat, and the menu under them. Put it beside whatever opens
 * the chat, not inside it.
 */
export function ChatMenu({ id, title, onChoose, className }: ChatMenuProps) {
  const { openChatAction } = useChatActions();
  const trigger = useRef<HTMLButtonElement>(null);
  const chose = useRef(false);

  const choose = (action: ChatAction["action"]) => {
    chose.current = true;
    onChoose?.();
    openChatAction({ action, id, title }, trigger.current);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          ref={trigger}
          type="button"
          aria-label={`Actions for ${title}`}
          className={cn(
            "flex h-8 w-8 shrink-0 items-center justify-center rounded-md hover:bg-foreground/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            className,
          )}
        >
          <MoreVertical aria-hidden className="w-4 h-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        // The dialog that was just opened takes the focus; the menu mustn't take it back.
        onCloseAutoFocus={(event) => {
          if (chose.current) event.preventDefault();
          chose.current = false;
        }}
      >
        <DropdownMenuItem onSelect={() => choose("rename")}>
          <Pencil aria-hidden />
          Rename
        </DropdownMenuItem>
        <DropdownMenuItem destructive onSelect={() => choose("delete")}>
          <Trash2 aria-hidden />
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
