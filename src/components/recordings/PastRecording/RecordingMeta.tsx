import { Badge } from "@/components/ui/badge";
import { FileText } from "lucide-react";

interface RecordingMetaProps {
  title: string;
  language: string;
  date: string;
  time: string;
  duration: string;
}

export function RecordingMeta({ title, language, date, time, duration }: RecordingMetaProps) {
  return (
    // Above the tabs this is kept short, to leave the room to the transcript.
    <div className="flex min-w-0 flex-col gap-1 pb-3 wide-page:flex-row wide-page:flex-wrap wide-page:items-center wide-page:justify-between wide-page:gap-4 wide-page:border-b wide-page:border-border wide-page:p-6">
      <div className="flex items-center gap-2 min-w-0 wide-page:gap-4">
        <h1 className="text-xl font-bold text-foreground truncate wide-page:text-2xl">{title}</h1>
        <Badge variant="outline" className="shrink-0 wide-page:ml-2">
          {language}
        </Badge>
      </div>
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground max-w-full wide-page:gap-x-6 wide-page:text-sm md:flex-shrink-0">
        <div className="flex items-center gap-2">
          <FileText aria-hidden className="hidden w-4 h-4 wide-page:block" />
          <span>
            <span className="hidden wide-page:inline">Transcript generated on </span>
            {date}
            <span className="hidden wide-page:inline">, {time}</span>
          </span>
        </div>
        <span aria-hidden className="wide-page:hidden">·</span>
        <span>
          Duration: <span className="font-mono">{duration}</span>
        </span>
      </div>
    </div>
  );
}
