import Link from "next/link";
import type { Ref } from "react";
import { SettingsRow, SettingsSection } from "@/components/settings/SettingsSection";
import { Button } from "@/components/ui/button";

interface DataSettingsProps {
  /** Where the export is downloaded from. */
  exportHref: string;
  deleteButtonRef: Ref<HTMLButtonElement>;
  onDeleteAccount: () => void;
}

export function DataSettings({ exportHref, deleteButtonRef, onDeleteAccount }: DataSettingsProps) {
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
      <SettingsRow title="Delete account" description="Permanently removes your account and everything in it.">
        <Button ref={deleteButtonRef} variant="destructive" onClick={onDeleteAccount}>
          Delete account
        </Button>
      </SettingsRow>
      <SettingsRow title="Terms and privacy" description="What you agree to, and how your data is handled.">
        <Button asChild variant="outline">
          <Link href="/terms" target="_blank" rel="noopener noreferrer">Terms of Service</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/privacy" target="_blank" rel="noopener noreferrer">Privacy Policy</Link>
        </Button>
      </SettingsRow>
    </SettingsSection>
  );
}
