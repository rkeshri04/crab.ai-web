import { SaveStatus, type SaveState } from "@/components/settings/SaveStatus";
import { SettingsRow, SettingsSection } from "@/components/settings/SettingsSection";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MAX_DISPLAY_NAME } from "@/lib/validation";

interface AccountSettingsProps {
  /** What the name field holds. */
  name: string;
  email: string;
  save: SaveState;
  onNameChange: (name: string) => void;
  onSaveName: () => void;
}

/** The Password row is drawn but not built, so its buttons are disabled. */
export function AccountSettings({ name, email, save, onNameChange, onSaveName }: AccountSettingsProps) {
  return (
    <SettingsSection title="Account" className="divide-y divide-border">
      <div className="pb-4">
        <SettingsRow title="Display name" description="How Crab.ai greets you.">
          <form
            className="flex items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              onSaveName();
            }}
          >
            <Input
              aria-label="Display name"
              autoComplete="name"
              maxLength={MAX_DISPLAY_NAME}
              value={name}
              onChange={(event) => onNameChange(event.target.value)}
              className="w-48 sm:w-56"
            />
            {/* Never disabled: a button that disables itself drops the keyboard's focus. */}
            <Button type="submit" variant="outline">
              Save
            </Button>
          </form>
        </SettingsRow>
        <SaveStatus save={save} />
      </div>
      <SettingsRow title="Email" description="The address you sign in with.">
        <span className="break-all text-sm text-foreground">{email}</span>
      </SettingsRow>
      <SettingsRow title="Password" description="For accounts that sign in with email." comingSoon>
        <Button variant="link" className="px-2" disabled>
          Forgot password?
        </Button>
        <Button variant="outline" disabled>
          Change password
        </Button>
      </SettingsRow>
    </SettingsSection>
  );
}
