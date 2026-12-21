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
    <div className="flex flex-wrap items-center justify-between gap-4 p-6 border-b border-border">
      <div className="flex items-center gap-4 min-w-0">
        <h1 className="text-2xl font-bold text-foreground truncate">{title}</h1>
        <Badge variant="outline" className="ml-2">
          {language}
        </Badge>
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm text-muted-foreground max-w-full md:flex-shrink-0">
        <div className="flex items-center gap-2">
          <FileText className="w-4 h-4" />
          <span>Transcript generated on {date}, {time}</span>
        </div>
        <span>
          Duration: <span className="font-mono">{duration}</span>
        </span>
      </div>
    </div>
  );
}
