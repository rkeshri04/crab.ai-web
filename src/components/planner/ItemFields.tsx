import { FolderPicker } from "@/components/folder/FolderPicker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { FolderTree } from "@/lib/folder-tree";
import { PLANNER_LIMITS, PLANNER_TYPES, type PlannerType } from "@/lib/planner/result";
import { TYPE_LABELS } from "@/lib/planner/view";
import type { NewPlannerItemInput } from "@/lib/validation";

/** An item as the form holds it: what an input shows, empty where there is none. */
export interface ItemDraft {
  type: PlannerType;
  title: string;
  dueDate: string;
  dueTime: string;
  notes: string;
  folderId: string | null;
}

/** The draft as the actions take it. A time without a date means nothing. */
export const toItemInput = (draft: ItemDraft): NewPlannerItemInput => ({
  type: draft.type,
  title: draft.title,
  dueDate: draft.dueDate || null,
  dueTime: (draft.dueDate && draft.dueTime) || null,
  notes: draft.notes,
  folderId: draft.folderId,
});

interface ItemFieldsProps {
  draft: ItemDraft;
  onChange: (changes: Partial<ItemDraft>) => void;
  tree: FolderTree;
  /** For a found item, whose course is its lecture's folder: shown instead of a choice. */
  fixedCourse?: string;
}

export function ItemFields({ draft, onChange, tree, fixedCourse }: ItemFieldsProps) {
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="planner-title">Title</Label>
        <Input
          id="planner-title"
          value={draft.title}
          maxLength={PLANNER_LIMITS.title}
          required
          onChange={(event) => onChange({ title: event.target.value })}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="planner-type">Type</Label>
        <Select value={draft.type} onValueChange={(type) => type && onChange({ type: type as PlannerType })}>
          <SelectTrigger id="planner-type">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PLANNER_TYPES.map((type) => (
              <SelectItem key={type} value={type}>
                {TYPE_LABELS[type]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="planner-date">Date</Label>
          <Input id="planner-date" type="date" value={draft.dueDate} onChange={(event) => onChange({ dueDate: event.target.value })} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="planner-time">Time</Label>
          <Input
            id="planner-time"
            type="time"
            value={draft.dueDate ? draft.dueTime : ""}
            disabled={!draft.dueDate}
            onChange={(event) => onChange({ dueTime: event.target.value })}
          />
        </div>
      </div>
      <div className="min-w-0 space-y-2">
        {fixedCourse === undefined ? (
          <>
            <Label htmlFor="planner-course">Course</Label>
            <FolderPicker id="planner-course" tree={tree} value={draft.folderId} withHome onChange={(folderId) => onChange({ folderId })} />
          </>
        ) : (
          <p className="text-sm">
            <span className="font-medium">Course: </span>
            {fixedCourse} <span className="text-muted-foreground">(the lecture&apos;s folder)</span>
          </p>
        )}
      </div>
      <div className="space-y-2">
        <Label htmlFor="planner-notes">Notes</Label>
        <textarea
          id="planner-notes"
          rows={3}
          maxLength={PLANNER_LIMITS.notes}
          value={draft.notes}
          onChange={(event) => onChange({ notes: event.target.value })}
          className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-base ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 md:text-sm"
        />
      </div>
    </div>
  );
}
