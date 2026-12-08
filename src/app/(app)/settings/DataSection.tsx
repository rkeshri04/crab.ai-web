"use client";

import { DataSettings } from "@/components/settings/PlaceholderSettings";
import { useIsClient } from "@/lib/use-is-client";

export function DataSection() {
  // The server doesn't know the viewer's time zone, which the file's dates are written in.
  const isClient = useIsClient();
  const query = isClient ? `?${new URLSearchParams({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })}` : "";
  return <DataSettings exportHref={`/api/export${query}`} />;
}
