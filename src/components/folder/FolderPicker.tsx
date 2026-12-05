import { Folder as FolderIcon } from "lucide-react";
import { FolderPath } from "@/components/folder/FolderPath";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { listFolders, pathTo, type FolderTree } from "@/lib/folder-tree";

const INDENT_REM = 0.75;

interface FolderPickerProps {
  /** For the label that names the picker. */
  id: string;
  tree: FolderTree;
  /** The chosen folder, which must be in the tree; null while there is none. */
  value: string | null;
  onChange: (folderId: string) => void;
  disabled?: boolean;
}

/** Chooses a folder from the tree, shown as an indented list. The chosen one is shown with its full path. */
export function FolderPicker({ id, tree, value, onChange, disabled }: FolderPickerProps) {
  return (
    // Inside a form, Radix can report "" while its hidden native select catches up.
    <Select value={value ?? ""} onValueChange={(next) => next && onChange(next)} disabled={disabled}>
      <SelectTrigger id={id} className="gap-2 text-left [&>span]:min-w-0 [&>span]:flex-1">
        <SelectValue placeholder="Choose a folder">
          <FolderPath path={pathTo(tree, value)} />
        </SelectValue>
      </SelectTrigger>
      <SelectContent className="max-h-[min(24rem,var(--radix-select-content-available-height))] w-[var(--radix-select-trigger-width)]">
        {listFolders(tree).map(({ folder, path }) => (
          <SelectItem key={folder.id} value={folder.id} textValue={folder.name} className="[&>span:last-child]:min-w-0 [&>span:last-child]:flex-1">
            <span className="flex items-center gap-2" style={{ paddingLeft: `${(path.length - 1) * INDENT_REM}rem` }}>
              <FolderIcon aria-hidden className="w-4 h-4 shrink-0" />
              <span title={folder.name} className="truncate">
                {/* Folders in different places can share a name; a screen reader hears where each one is. */}
                <span className="sr-only">{path.slice(0, -1).map((ancestor) => `${ancestor.name} / `)}</span>
                {folder.name}
              </span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
