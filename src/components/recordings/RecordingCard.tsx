import { FileText, Folder as FolderIcon } from "lucide-react";
import { FolderPath } from "@/components/folder/FolderPath";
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
  onClick: () => void;
}

export function RecordingCard({ title, preview, date, duration, status, folderPath, onClick }: RecordingCardProps) {
  return (
    <Card 
      className="flex flex-col cursor-pointer hover:shadow-lg transition-all duration-200 hover:-translate-y-1 bg-card border-border"
      onClick={onClick}
    >
      <CardContent className="flex flex-1 flex-col p-6">
        <div className="flex items-start justify-between mb-4">
          <div className="w-10 h-10 rounded-lg bg-secondary flex items-center justify-center">
            <FileText className="w-5 h-5 text-muted-foreground" />
          </div>
          <span className="text-xs text-muted-foreground font-mono">{date}</span>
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
  );
}
