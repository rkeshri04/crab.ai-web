"use client";

import { useState } from "react";
import { AppLink } from "@/components/layout/AppLink";
import { SettingsRow, SettingsSection } from "@/components/settings/SettingsSection";
import { UsageDialog } from "@/components/settings/UsageDialog";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";

/** What the sidebar holds elsewhere, for the iOS app, which has no sidebar. */
export function NativeMoreSection() {
  const { signOut } = useAuth();
  const [usageOpen, setUsageOpen] = useState(false);

  return (
    <div className="hidden native:block">
      <SettingsSection title="More" className="divide-y divide-border">
        <SettingsRow title="Usage" description="Your plan, and how much of it you have used.">
          <Button variant="outline" onClick={() => setUsageOpen(true)}>
            View usage
          </Button>
        </SettingsRow>
        <SettingsRow title="Trash" description="Deleted folders and recordings.">
          <Button asChild variant="outline">
            <AppLink href="/trash">Open Trash</AppLink>
          </Button>
        </SettingsRow>
        <SettingsRow title="Sign out" description="Sign out of Crab.ai on this phone.">
          <Button variant="outline" busyLabel="Signing out…" onClick={signOut}>
            Sign out
          </Button>
        </SettingsRow>
      </SettingsSection>
      <UsageDialog open={usageOpen} onClose={() => setUsageOpen(false)} />
    </div>
  );
}
