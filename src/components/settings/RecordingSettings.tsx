import { SaveStatus, type SaveState } from "@/components/settings/SaveStatus";
import { SettingsRow, SettingsSection } from "@/components/settings/SettingsSection";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LANGUAGES } from "@/lib/utils";

interface RecordingSettingsProps {
  language: string;
  save: SaveState;
  /** Called with the chosen code; choosing is what saves. */
  onLanguageChange: (language: string) => void;
}

export function RecordingSettings({ language, save, onLanguageChange }: RecordingSettingsProps) {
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
      <SaveStatus save={save} />
    </SettingsSection>
  );
}
