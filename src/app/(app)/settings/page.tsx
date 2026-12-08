import { PageFrame } from "@/components/layout/PageFrame";
import { DataSettings } from "@/components/settings/PlaceholderSettings";
import { PlanSettings } from "@/components/settings/PlanSettings";
import { SettingsHeader } from "@/components/settings/SettingsHeader";
import { isPlanEnabled } from "@/lib/flags";
import { AccountSection } from "./AccountSection";
import { AppearanceSettings } from "./AppearanceSettings";
import { RecordingSection } from "./RecordingSection";

/** "/settings": account and preferences. Plan and usage are in the account menu's Usage dialog. */
export default function SettingsPage() {
  return (
    <PageFrame className="max-w-4xl" header={<SettingsHeader />}>
      <div className="space-y-8">
        <AccountSection />
        {isPlanEnabled(process.env.enable_plan) && <PlanSettings />}
        <AppearanceSettings />
        <RecordingSection />
        <DataSettings />
      </div>
    </PageFrame>
  );
}
