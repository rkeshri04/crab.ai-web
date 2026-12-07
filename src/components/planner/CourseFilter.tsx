import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { listFolders, type FolderTree } from "@/lib/folder-tree";

/** The value for no filter, which the Select needs as a string. Never a folder id. */
const ALL = "all";

interface CourseFilterProps {
  tree: FolderTree;
  /** A folder in the tree, or null for every course. */
  value: string | null;
  onChange: (folderId: string | null) => void;
}

/** Narrows the Planner to one folder and its subfolders. */
export function CourseFilter({ tree, value, onChange }: CourseFilterProps) {
  return (
    <Select value={value ?? ALL} onValueChange={(next) => onChange(next === ALL ? null : next)}>
      <SelectTrigger aria-label="Course" className="min-w-0 flex-1 gap-2 sm:w-52 sm:flex-none">
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="max-h-[min(24rem,var(--radix-select-content-available-height))] max-w-[calc(100vw-2rem)]">
        <SelectItem value={ALL}>All courses</SelectItem>
        {listFolders(tree).map(({ folder, path }) => (
          <SelectItem key={folder.id} value={folder.id} textValue={folder.name}>
            <span className="block truncate" style={{ paddingLeft: `${(path.length - 1) * 0.75}rem` }}>
              {/* Folders in different places can share a name. */}
              <span className="sr-only">{path.slice(0, -1).map((ancestor) => `${ancestor.name} / `)}</span>
              {folder.name}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
