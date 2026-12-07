import { PageFrame } from "@/components/layout/PageFrame";
import { SettingsHeader } from "@/components/settings/SettingsHeader";
import { AppearanceSettings } from "./AppearanceSettings";

/** "/settings": how the app looks. Plan and usage are in the account menu's Usage dialog. */
export default function SettingsPage() {
  return (
    <PageFrame className="max-w-4xl" header={<SettingsHeader />}>
      <AppearanceSettings />
    </PageFrame>
  );
}
