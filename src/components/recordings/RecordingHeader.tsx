import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { cn, formatTime, getLanguageLabel, LANGUAGES } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Square } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export type RecordingState =
  | "recording"
  /** The user muted the microphone. */
  | "muted"
  /** Recording, but speech isn't being transcribed. */
  | "not-listening"
  | "saving"
  /** Stopped, and saving failed. */
  | "unsaved"
  /** The browser can't record at all. */
  | "unsupported";

const BADGE: Record<RecordingState, { label: string; variant: BadgeProps["variant"] }> = {
  recording: { label: "RECORDING", variant: "destructive" },
  muted: { label: "MUTED", variant: "outline" },
  "not-listening": { label: "NOT LISTENING", variant: "outline" },
  saving: { label: "STOPPED", variant: "secondary" },
  unsaved: { label: "NOT SAVED", variant: "outline" },
  unsupported: { label: "NOT RECORDING", variant: "outline" },
};

const BUTTON_LABEL: Record<RecordingState, string> = {
  recording: "Stop & Save",
  muted: "Stop & Save",
  "not-listening": "Stop & Save",
  saving: "Saving...",
  unsaved: "Retry save",
  unsupported: "Stop & Save",
};

interface RecordingHeaderProps {
  title: string;
  language: string;
  seconds: number;
  state: RecordingState;
  onStopClick: () => void;
  onLanguageChange: (lang: string) => void;
}

/** One row on wide screens; below `lg`, the controls go under the title. */
export function RecordingHeader({ title, language, seconds, state, onStopClick, onLanguageChange }: RecordingHeaderProps) {
  const badge = BADGE[state];
  const live = state === "recording" || state === "muted" || state === "not-listening";

  return (
    <header className="flex flex-col gap-3 border-b border-border bg-card px-4 py-3 lg:flex-row lg:items-center lg:justify-between lg:px-6 lg:py-4">
      <div className="flex min-w-0 items-center gap-3 lg:gap-4">
        <Badge variant={badge.variant} className={cn("shrink-0 gap-2", state === "recording" && "animate-pulse-recording")}>
          <span className="w-2 h-2 rounded-full bg-current" />
          {badge.label}
        </Badge>
        <Separator orientation="vertical" className="h-6" />
        <span className="truncate font-medium text-foreground">{title}</span>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-3 lg:gap-6">
        <span className="text-muted-foreground flex items-center gap-2">
          <Separator orientation="vertical" className="hidden h-6 lg:mr-2 lg:block" />
          <span className="hidden lg:inline">
            Language: <span className="text-foreground">{getLanguageLabel(language)}</span>
          </span>
          <Select value={language} onValueChange={onLanguageChange} disabled={!live}>
            <SelectTrigger aria-label="Spoken language" className="w-[110px] h-8 text-xs lg:w-[140px]">
              <SelectValue placeholder="Select language" />
            </SelectTrigger>
            <SelectContent>
              {LANGUAGES.map(({ code, label }) => (
                <SelectItem key={code} value={code}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </span>
        <span className="ml-auto text-2xl font-mono text-foreground">{formatTime(seconds)}</span>
        <Button
          variant="recording"
          size="lg"
          className="px-4 lg:px-8"
          onClick={onStopClick}
          disabled={state === "saving" || state === "unsupported"}
        >
          <Square className="w-4 h-4 mr-2 fill-current" />
          {BUTTON_LABEL[state]}
        </Button>
      </div>
    </header>
  );
}
