import { useRef } from "react";
import { FolderInput, MoreVertical, Pencil, Trash2 } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useFolderActions, type ItemAction } from "@/context/FolderActionsContext";
import { cn } from "@/lib/utils";

interface ItemMenuProps {
  kind: ItemAction["kind"];
  id: string;
  /** The folder's name or the recording's title, which the button is labelled with. */
  name: string;
  /** Called when something is chosen, before its dialog opens (the phone menu closes itself). */
  onChoose?: () => void;
  disabled?: boolean;
  className?: string;
}

/**
 * The three dots of a folder or recording, and the menu under them. Used by the
 * sidebar, the cards and the folder header, so they offer the same things. Put it
 * beside whatever opens the item, not inside it.
 */
export function ItemMenu({ kind, id, name, onChoose, disabled, className }: ItemMenuProps) {
  const { openAction } = useFolderActions();
  const trigger = useRef<HTMLButtonElement>(null);
  const chose = useRef(false);

  const choose = (action: ItemAction) => {
    chose.current = true;
    onChoose?.();
    openAction(action, trigger.current);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          ref={trigger}
          type="button"
          aria-label={`Actions for ${name}`}
          disabled={disabled}
          className={cn(
            "flex h-8 w-8 shrink-0 items-center justify-center rounded-md hover:bg-foreground/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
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
        {kind === "folder" && (
          <DropdownMenuItem onSelect={() => choose({ kind, id, action: "rename" })}>
            <Pencil aria-hidden />
            Rename
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => choose({ kind, id, action: "move" })}>
          <FolderInput aria-hidden />
          Move to…
        </DropdownMenuItem>
        {kind === "folder" && (
          <DropdownMenuItem destructive onSelect={() => choose({ kind, id, action: "delete" })}>
            <Trash2 aria-hidden />
            Delete
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
