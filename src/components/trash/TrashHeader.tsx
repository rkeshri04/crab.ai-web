import type { ReactNode, Ref } from "react";
import { TRASH_DAYS } from "@/lib/validation";

interface TrashHeaderProps {
  /** Lets the page put the focus here, when the control that had it is gone. */
  headingRef?: Ref<HTMLHeadingElement>;
  /** Beside the title, for what acts on the whole of Trash. */
  action?: ReactNode;
}

export function TrashHeader({ headingRef, action }: TrashHeaderProps) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between mb-6">
      <div>
        <h1 ref={headingRef} tabIndex={-1} className="text-3xl font-bold text-foreground mb-2 focus:outline-none">
          Trash
        </h1>
        <p className="text-muted-foreground">Deleted folders and recordings stay here for {TRASH_DAYS} days, then are deleted for good.</p>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
