import { Folder as FolderIcon, Home } from "lucide-react";
import { FolderPath } from "@/components/folder/FolderPath";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { listFolders, pathTo, type FolderTree } from "@/lib/folder-tree";

const INDENT_REM = 0.75;
/** Home's value in the Select, which only takes strings. Never a folder id. */
const HOME = "home";
const itemClass = "[&>span:last-child]:min-w-0 [&>span:last-child]:flex-1";

interface FolderPickerProps {
  /** For the label that names the picker. */
  id: string;
  tree: FolderTree;
  /** The chosen folder, which must be in the tree. Null is Home with `withHome`, and otherwise nothing yet. */
  value: string | null;
  onChange: (folderId: string | null) => void;
  /** Offers Home, the top level, above the folders. */
  withHome?: boolean;
  /** Folders that are listed but can't be chosen. */
  blockedIds?: ReadonlySet<string>;
  disabled?: boolean;
  "aria-describedby"?: string;
}

/** Chooses a folder from the tree, shown as an indented list. The chosen one is shown with its full path. */
export function FolderPicker({ id, tree, value, onChange, withHome, blockedIds, disabled, ...aria }: FolderPickerProps) {
  return (
    <Select
      value={value ?? (withHome ? HOME : "")}
      // Inside a form, Radix can report "" while its hidden native select catches up.
      onValueChange={(next) => next && onChange(next === HOME ? null : next)}
      disabled={disabled}
    >
      <SelectTrigger id={id} className="gap-2 text-left [&>span]:min-w-0 [&>span]:flex-1" {...aria}>
        <SelectValue placeholder="Choose a folder">
          <FolderPath path={pathTo(tree, value)} />
        </SelectValue>
      </SelectTrigger>
      <SelectContent className="max-h-[min(24rem,var(--radix-select-content-available-height))] w-[var(--radix-select-trigger-width)]">
        {withHome && (
          <SelectItem value={HOME} textValue="Home" className={itemClass}>
            <span className="flex items-center gap-2">
              <Home aria-hidden className="w-4 h-4 shrink-0" />
              Home
            </span>
          </SelectItem>
        )}
        {listFolders(tree).map(({ folder, path }) => (
          <SelectItem key={folder.id} value={folder.id} textValue={folder.name} disabled={blockedIds?.has(folder.id)} className={itemClass}>
            {/* Under Home, the top-level folders are indented too. */}
            <span className="flex items-center gap-2" style={{ paddingLeft: `${(path.length - (withHome ? 0 : 1)) * INDENT_REM}rem` }}>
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
