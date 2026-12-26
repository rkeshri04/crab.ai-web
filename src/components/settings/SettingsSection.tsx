import { useId, type ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface SettingsSectionProps {
  title: string;
  /** Classes of the card. */
  className?: string;
  children: ReactNode;
}

/** A titled card of the settings page. */
export function SettingsSection({ title, className, children }: SettingsSectionProps) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="mb-3 text-lg font-semibold text-foreground">
        {title}
      </h2>
      <Card className={cn("border-border bg-card p-4 md:p-6", className)}>{children}</Card>
    </section>
  );
}

interface SettingsRowProps {
  title: string;
  description: string;
  /** A line under the description about what the control just did. Pass "" while there is nothing to say. */
  status?: string;
  className?: string;
  /** The control, beside the words, or under them on a phone. */
  children?: ReactNode;
}

export function SettingsRow({ title, description, status, className, children }: SettingsRowProps) {
  return (
    <div className={cn("flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-6", className)}>
      <div className="min-w-0">
        <h3 className="font-medium text-foreground">{title}</h3>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        {/* In the page from the start, or screen readers can miss what appears in it. */}
        {status !== undefined && (
          <p role="status" className={cn("text-sm text-muted-foreground", status && "mt-2")}>
            {status}
          </p>
        )}
      </div>
      {children && <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">{children}</div>}
    </div>
  );
}
