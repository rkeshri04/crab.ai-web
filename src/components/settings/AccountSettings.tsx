import type { ReactNode } from "react";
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
  /** The Password row, which keeps its own state. */
  passwordRow: ReactNode;
}

export function AccountSettings({ name, email, save, onNameChange, onSaveName, passwordRow }: AccountSettingsProps) {
  return (
    <SettingsSection title="Account" className="divide-y divide-border">
      {/* Named, as its status lines and the password's would otherwise be told apart by nothing. */}
      <div role="group" aria-label="Display name" className="pb-4">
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
      {passwordRow}
    </SettingsSection>
  );
}
