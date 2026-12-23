import { Link, useNative } from "@nextshell/web";
import type { MouseEventHandler, Ref } from "react";
import { SettingsRow, SettingsSection } from "@/components/settings/SettingsSection";
import { Button } from "@/components/ui/button";

interface DataSettingsProps {
  /** Where the export is downloaded from. */
  exportHref: string;
  /** What to say once an export has been asked for; empty otherwise. */
  exportNotice: string;
  onExport: MouseEventHandler;
  deleteButtonRef: Ref<HTMLButtonElement>;
  onDeleteAccount: () => void;
}

export function DataSettings({ exportHref, exportNotice, onExport, deleteButtonRef, onDeleteAccount }: DataSettingsProps) {
  // The app opens them as a sheet; it has no tabs.
  const newTab = useNative() ? {} : { target: "_blank", rel: "noopener noreferrer" };
  return (
    <SettingsSection title="Your data" className="divide-y divide-border">
      {/* The iOS app can't save downloads. */}
      <SettingsRow className="native:hidden" title="Export my data" description="Download your transcripts and summaries." status={exportNotice}>
        {/* A plain link: the browser saves the file as it arrives and reports a failed download. */}
        {/* aria-disabled, not removed or disabled: the link keeps the focus. */}
        <Button asChild variant="outline" className="aria-disabled:opacity-50">
          <a href={exportHref} download onClick={onExport} aria-disabled={exportNotice !== "" || undefined}>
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
          <Link href="/terms" {...newTab}>Terms of Service</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/privacy" {...newTab}>Privacy Policy</Link>
        </Button>
      </SettingsRow>
    </SettingsSection>
  );
}
