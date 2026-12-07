import { PageFrame } from "@/components/layout/PageFrame";
import { DataSettings, RecordingSettings } from "@/components/settings/PlaceholderSettings";
import { SettingsHeader } from "@/components/settings/SettingsHeader";
import { AccountSection } from "./AccountSection";
import { AppearanceSettings } from "./AppearanceSettings";

/** "/settings": account and preferences. Plan and usage are in the account menu's Usage dialog. */
export default function SettingsPage() {
  return (
    <PageFrame className="max-w-4xl" header={<SettingsHeader />}>
      <div className="space-y-8">
        <AccountSection />
        <AppearanceSettings />
        <RecordingSettings />
        <DataSettings />
      </div>
    </PageFrame>
  );
}
