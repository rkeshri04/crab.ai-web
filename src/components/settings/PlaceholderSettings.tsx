import { SettingsRow, SettingsSection } from "@/components/settings/SettingsSection";
import { Button } from "@/components/ui/button";

interface DataSettingsProps {
  /** Where the export is downloaded from. */
  exportHref: string;
}

/* Delete account is drawn but not built, so it is disabled and marked. */

export function DataSettings({ exportHref }: DataSettingsProps) {
  return (
    <SettingsSection title="Your data" className="divide-y divide-border">
      <SettingsRow title="Export my data" description="Download your transcripts and summaries.">
        {/* A plain link: the browser saves the file as it arrives and reports a failed download. */}
        <Button asChild variant="outline">
          <a href={exportHref} download>
            Export
          </a>
        </Button>
      </SettingsRow>
      <SettingsRow title="Delete account" description="Permanently removes your account and everything in it." comingSoon>
        <Button variant="destructive" disabled>
          Delete account
        </Button>
      </SettingsRow>
    </SettingsSection>
  );
}
