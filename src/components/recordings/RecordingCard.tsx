import { useId } from "react";
import { FileText, Folder as FolderIcon } from "lucide-react";
import { FolderPath } from "@/components/folder/FolderPath";
import { ItemMenu } from "@/components/folder/ItemMenu";
import { AppLink, pendingPulse } from "@/components/layout/AppLink";
import { Card, CardContent } from "@/components/ui/card";
import { formatShortDuration, type Folder, type RecordingStatus } from "@/lib/dashboard";
import { recordingHref } from "@/lib/routes";
import { cn } from "@/lib/utils";

interface RecordingCardProps {
  id: string;
  title: string;
  preview: string;
  date: string;
  /** The length, which is only known once the recording is saved. */
  seconds: number;
  status: RecordingStatus;
  /** Where the recording is (see pathTo), for lists that mix folders. Empty is Home. */
  folderPath?: readonly Folder[];
  /** Holds back the menu while the page is still loading. */
  pending?: boolean;
}

export function RecordingCard({ id, title, preview, date, seconds, status, folderPath, pending }: RecordingCardProps) {
  const titleId = useId();

  return (
    // The menu sits beside the link, not in it, so using it doesn't open the recording. They lift together.
    <div className="group relative transition-transform duration-200 hover:-translate-y-1 has-[[data-state=open]]:-translate-y-1">
      {/* Named by the title alone, rather than by everything on the card. */}
      <AppLink
        href={recordingHref(id)}
        aria-labelledby={titleId}
        className={cn("group/card block h-full rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", pendingPulse)}
      >
        <Card className="h-full cursor-pointer transition-shadow duration-200 group-hover:shadow-lg bg-card border-border group-data-[pending]/card:border-primary group-data-[pending]/card:bg-primary/5">
          <CardContent className="p-6">
            <div className="flex items-start justify-between mb-4">
              <div className="w-10 h-10 rounded-lg bg-secondary flex items-center justify-center">
                <FileText className="w-5 h-5 text-muted-foreground" />
              </div>
              <p className="mr-7 text-xs text-muted-foreground font-mono">
                {date}
                {date && <span aria-hidden> · </span>}
                {status === "ready" ? (
                  <span>
                    <span className="sr-only">Duration: </span>
                    {formatShortDuration(seconds)}
                  </span>
                ) : (
                  <span className="text-amber-700 dark:text-amber-400">Not saved</span>
                )}
              </p>
            </div>

            <h3 id={titleId} className="text-lg font-semibold text-foreground mb-2">{title}</h3>
            {folderPath && (
              <p className="mb-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                <FolderIcon aria-hidden className="w-3.5 h-3.5 shrink-0" />
                <FolderPath path={folderPath} />
              </p>
            )}
            <p className="text-sm text-muted-foreground line-clamp-2">{preview}</p>
          </CardContent>
        </Card>
      </AppLink>
      <ItemMenu kind="recording" id={id} name={title} disabled={pending} className="absolute right-3 top-4 text-muted-foreground" />
    </div>
  );
}
