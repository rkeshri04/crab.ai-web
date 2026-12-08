import { SettingsRow, SettingsSection } from "@/components/settings/SettingsSection";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn, LANGUAGES } from "@/lib/utils";

/** How saving the last choice is going. */
export type SaveState = { status: "idle" | "saving" | "saved" } | { status: "failed"; error: string };

interface RecordingSettingsProps {
  language: string;
  save: SaveState;
  /** Called with the chosen code; choosing is what saves. */
  onLanguageChange: (language: string) => void;
}

const PROGRESS = { idle: "", saving: "Saving…", saved: "Saved", failed: "" };

export function RecordingSettings({ language, save, onLanguageChange }: RecordingSettingsProps) {
  const failed = save.status === "failed";
  return (
    <SettingsSection title="Recording">
      {/* On its own, so that the row is still the last of its kind and drops its bottom padding. */}
      <div>
        <SettingsRow title="Default language" description="Preselected when you start a new recording.">
          <Select value={language} onValueChange={onLanguageChange}>
            <SelectTrigger aria-label="Default language" className="w-48 sm:w-56">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LANGUAGES.map(({ code, label }) => (
                <SelectItem key={code} value={code}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingsRow>
      </div>
      {/* Both are in the page from the start, or screen readers can miss what appears in them. */}
      <p role="status" className={cn("text-sm text-muted-foreground sm:text-right", PROGRESS[save.status] && "mt-2")}>
        {PROGRESS[save.status]}
      </p>
      <p role="alert" className={cn("text-sm text-destructive sm:text-right", failed && "mt-2")}>
        {failed && save.error}
      </p>
    </SettingsSection>
  );
}
