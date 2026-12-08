import { SettingsRow, SettingsSection } from "@/components/settings/SettingsSection";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/*
 * Settings that are drawn but not built: every control is disabled, so nothing
 * looks as if it worked. Replace one section at a time with a working one.
 */

export function AccountSettings({ name, email }: { name: string; email: string }) {
  return (
    <SettingsSection title="Account" comingSoon className="divide-y divide-border">
      <SettingsRow title="Display name" description="How Crab.ai greets you.">
        <Input aria-label="Display name" value={name} disabled readOnly className="w-48 sm:w-56" />
        <Button variant="outline" disabled>
          Save
        </Button>
      </SettingsRow>
      <SettingsRow title="Email" description="The address you sign in with.">
        <span className="break-all text-sm text-foreground">{email}</span>
      </SettingsRow>
      <SettingsRow title="Password" description="For accounts that sign in with email.">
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

export function DataSettings() {
  return (
    <SettingsSection title="Your data" comingSoon className="divide-y divide-border">
      <SettingsRow title="Export my data" description="Download your transcripts and summaries.">
        <Button variant="outline" disabled>
          Export
        </Button>
      </SettingsRow>
      <SettingsRow title="Delete account" description="Permanently removes your account and everything in it.">
        <Button variant="destructive" disabled>
          Delete account
        </Button>
      </SettingsRow>
    </SettingsSection>
  );
}
