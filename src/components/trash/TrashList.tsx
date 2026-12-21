import { FileText, Folder as FolderIcon, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useIsClient } from "@/hooks/use-is-client";
import { describeContents } from "@/lib/folder-tree";
import { daysLeftLabel, trashDaysLeft, type TrashEntry } from "@/lib/trash";

interface TrashListProps {
  entries: readonly TrashEntry[];
  /** Holds back the buttons while a change is being made. */
  disabled: boolean;
  /** The entry being restored: only its button shows it is working. */
  restoringId?: string | null;
  onRestore: (entry: TrashEntry) => void;
  /** `trigger` is the button pressed, for the focus to go back to. */
  onDeleteForever: (entry: TrashEntry, trigger: HTMLElement) => void;
}

/** What is in Trash, in the order given: where each entry was, what went with it and how long it has left. */
export function TrashList({ entries, disabled, restoringId, onRestore, onDeleteForever }: TrashListProps) {
  // The days left depend on the viewer's clock.
  const isClient = useIsClient();

  return (
    <ul aria-label="Items in Trash" className="space-y-3">
      {entries.map((entry) => {
        const Icon = entry.kind === "folder" ? FolderIcon : FileText;
        return (
          <li key={entry.id}>
            <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center bg-card border-border">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <div className="w-10 h-10 shrink-0 rounded-lg bg-secondary flex items-center justify-center">
                  <Icon aria-hidden className="w-5 h-5 text-muted-foreground" />
                </div>
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <h2 className="font-semibold text-foreground">
                    <span className="sr-only">{entry.kind === "folder" ? "Folder: " : "Recording: "}</span>
                    {entry.name}
                  </h2>
                  <p className="text-sm text-muted-foreground">Was in {["Home", ...entry.path].join(" / ")}</p>
                  <p className="text-xs text-muted-foreground">
                    {entry.kind === "folder" && `${describeContents({ folders: entry.folder_count, recordings: entry.recording_count })} · `}
                    {isClient ? daysLeftLabel(trashDaysLeft(entry.deleted_at)) : " "}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={disabled}
                  busy={restoringId === entry.id}
                  busyLabel="Restoring…"
                  aria-label={`Restore ${entry.name}`}
                  onClick={() => onRestore(entry)}
                >
                  <RotateCcw aria-hidden />
                  Restore
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  disabled={disabled}
                  aria-label={`Delete ${entry.name} forever`}
                  onClick={(event) => onDeleteForever(entry, event.currentTarget)}
                >
                  <Trash2 aria-hidden />
                  Delete forever
                </Button>
              </div>
            </Card>
          </li>
        );
      })}
    </ul>
  );
}
