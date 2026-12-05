import { FileText, Folder as FolderIcon } from "lucide-react";
import { FolderPath } from "@/components/folder/FolderPath";
import { ItemMenu } from "@/components/folder/ItemMenu";
import { Card, CardContent } from "@/components/ui/card";
import type { Folder } from "@/lib/dashboard";

interface RecordingCardProps {
  id: string;
  title: string;
  preview: string;
  date: string;
  duration: string;
  status: "ready" | "processing" | "recording";
  /** Where the recording is (see pathTo), for lists that mix folders. Empty is Home. */
  folderPath?: readonly Folder[];
  /** Holds back the menu while the page is still loading. */
  pending?: boolean;
  onClick: () => void;
}

export function RecordingCard({ id, title, preview, date, duration, status, folderPath, pending, onClick }: RecordingCardProps) {
  return (
    // The menu sits beside the clickable card, not in it, so using it doesn't open the recording. They lift together.
    <div className="group relative transition-transform duration-200 hover:-translate-y-1 has-[[data-state=open]]:-translate-y-1">
      <Card
        className="flex h-full flex-col cursor-pointer transition-shadow duration-200 group-hover:shadow-lg bg-card border-border"
        onClick={onClick}
      >
        <CardContent className="flex flex-1 flex-col p-6">
          <div className="flex items-start justify-between mb-4">
            <div className="w-10 h-10 rounded-lg bg-secondary flex items-center justify-center">
              <FileText className="w-5 h-5 text-muted-foreground" />
            </div>
            <span className="mr-7 text-xs text-muted-foreground font-mono">{date}</span>
          </div>

          <h3 className="text-lg font-semibold text-foreground mb-2">{title}</h3>
          {folderPath && (
            <p className="mb-2 flex items-center gap-1.5 text-xs text-muted-foreground">
              <FolderIcon aria-hidden className="w-3.5 h-3.5 shrink-0" />
              <FolderPath path={folderPath} />
            </p>
          )}
          <p className="text-sm text-muted-foreground line-clamp-2 mb-4">{preview}</p>

          {/* Cards in a row share a height, so this lines up across them however long the text is. */}
          <div className="mt-auto flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className={`w-2 h-2 rounded-full ${status === "ready" ? "bg-success" : status === "recording" ? "bg-recording-red animate-pulse" : "bg-yellow-500"}`} />
              <span className="text-sm text-success font-medium capitalize">{status}</span>
            </div>
            <span className="text-sm text-muted-foreground font-mono">{duration}</span>
          </div>
        </CardContent>
      </Card>
      <ItemMenu kind="recording" id={id} name={title} disabled={pending} className="absolute right-3 top-4 text-muted-foreground" />
    </div>
  );
}
