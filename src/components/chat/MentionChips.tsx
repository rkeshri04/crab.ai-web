import { FileText, Folder, X } from "lucide-react";
import { mentionKey } from "@/lib/chat/mentions";
import { cn } from "@/lib/utils";
import type { StoredMention } from "@/lib/validation";

export const MentionIcon = ({ type }: { type: StoredMention["type"] }) => {
  const Icon = type === "folder" ? Folder : FileText;
  return <Icon aria-hidden className="size-3.5 shrink-0" />;
};

const kind = { folder: "Folder", recording: "Recording" } as const;

interface MentionChipsProps {
  mentions: (StoredMention & { missing?: boolean })[];
  /** Names the list for screen readers. */
  label: string;
  /** Gives each chip a remove button. */
  onRemove?: (mention: StoredMention) => void;
  disabled?: boolean;
  className?: string;
}

/** Folders and recordings a question is limited to. */
export function MentionChips({ mentions, label, onRemove, disabled, className }: MentionChipsProps) {
  if (mentions.length === 0) return null;

  return (
    <ul aria-label={label} className={cn("flex flex-wrap gap-1.5", className)}>
      {mentions.map((mention) => (
        <li
          key={mentionKey(mention)}
          className={cn(
            "flex min-w-0 max-w-full items-center gap-1.5 rounded-md border px-2 py-1 text-xs",
            mention.missing ? "border-destructive text-destructive" : "border-border bg-muted text-foreground",
          )}
        >
          <MentionIcon type={mention.type} />
          <span className="sr-only">{kind[mention.type]}: </span>
          <span className="min-w-0 max-w-[16rem] truncate" title={mention.name}>
            {mention.name}
          </span>
          {mention.missing && <span className="shrink-0">(no longer available)</span>}
          {onRemove && (
            <button
              type="button"
              aria-label={`Remove ${mention.name}`}
              disabled={disabled}
              onClick={() => onRemove(mention)}
              className="-my-1 -mr-1.5 flex size-6 shrink-0 items-center justify-center rounded hover:bg-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              <X aria-hidden className="size-3.5" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
