import { PageFrame } from "@/components/layout/PageFrame";
import { SettingsHeader } from "@/components/settings/SettingsHeader";

/** "/settings": nothing to set yet. Plan and usage are in the account menu's Usage dialog. */
export default function SettingsPage() {
  return (
    <PageFrame className="max-w-4xl" header={<SettingsHeader />}>
      {null}
    </PageFrame>
  );
}
