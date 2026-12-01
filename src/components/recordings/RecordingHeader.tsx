import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { formatTime, getLanguageLabel } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Square } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

interface RecordingHeaderProps {
  title: string;
  language: string;
  seconds: number;
  isStopping: boolean;
  onStopClick: () => void;
  onLanguageChange: (lang: string) => void;
}

export function RecordingHeader({ title, language, seconds, isStopping, onStopClick, onLanguageChange }: RecordingHeaderProps) {
  return (
    <header className="flex items-center justify-between px-6 py-4 border-b border-border bg-card">
      <div className="flex items-center gap-4">
        <Badge variant="destructive" className="gap-2 animate-pulse-recording">
          <span className="w-2 h-2 rounded-full bg-current" />
          RECORDING
        </Badge>
        <Separator orientation="vertical" className="h-6" />
        <span className="font-medium text-foreground">{title}</span>
        <Separator orientation="vertical" className="h-6" />
        <span className="text-muted-foreground flex items-center gap-2">
          <span>
            Language: <span className="text-foreground">{getLanguageLabel(language)}</span>
          </span>
          <Select value={language} onValueChange={onLanguageChange}>
            <SelectTrigger className="w-[140px] h-8 text-xs">
              <SelectValue placeholder="Select language" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="en">English</SelectItem>
              <SelectItem value="es">Spanish</SelectItem>
              <SelectItem value="fr">French</SelectItem>
              <SelectItem value="de">German</SelectItem>
              <SelectItem value="ja">Japanese</SelectItem>
            </SelectContent>
          </Select>
        </span>
      </div>
      <div className="flex items-center gap-6">
        <span className="text-2xl font-mono text-foreground">{formatTime(seconds)}</span>
        <Button variant="recording" size="lg" onClick={onStopClick} disabled={isStopping}>
          <Square className="w-4 h-4 mr-2 fill-current" />
          {isStopping ? "Saving..." : "Stop & Save"}
        </Button>
      </div>
    </header>
  );
}
