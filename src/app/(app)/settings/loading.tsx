import { PageFrame } from "@/components/layout/PageFrame";
import { SettingsHeader } from "@/components/settings/SettingsHeader";

export default function SettingsLoading() {
  return (
    <PageFrame className="max-w-4xl" header={<SettingsHeader />}>
      <p role="status" className="text-muted-foreground">
        Loading your usage…
      </p>
    </PageFrame>
  );
}
