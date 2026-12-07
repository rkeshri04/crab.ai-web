import type { ReactNode, Ref } from "react";

interface PlannerHeaderProps {
  /** Lets the page put the focus here, when the control that had it is gone. */
  headingRef?: Ref<HTMLHeadingElement>;
  /** Beside the title: the course filter, the view switch and Add. */
  actions?: ReactNode;
  /** Under the title: what waits for the user. */
  children?: ReactNode;
}

export function PlannerHeader({ headingRef, actions, children }: PlannerHeaderProps) {
  return (
    <div className="mb-4 space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 ref={headingRef} tabIndex={-1} className="text-3xl font-bold text-foreground focus:outline-none">
          Planner
        </h1>
        {actions && <div className="flex min-w-0 items-center gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  );
}
