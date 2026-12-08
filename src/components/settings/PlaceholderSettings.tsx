import { SettingsRow, SettingsSection } from "@/components/settings/SettingsSection";
import { Button } from "@/components/ui/button";

/*
 * Settings that are drawn but not built: every control is disabled, so nothing
 * looks as if it worked. Replace one section at a time with a working one.
 */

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
