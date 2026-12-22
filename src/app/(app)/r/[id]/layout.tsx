"use client";

import type { CSSProperties, ReactNode } from "react";
import { useParams } from "next/navigation";
import { RecordingBreadcrumbs } from "@/components/folder/RecordingBreadcrumbs";
import { useLayoutPreference } from "@/context/LayoutPreferenceContext";
import { useUserData } from "@/context/UserDataContext";
import { PANEL_CSS_WIDTH } from "@/lib/layout-preference";
import { cn } from "@/lib/utils";

/**
 * Around a recording and its loading screen. The breadcrumbs are here because
 * the page remounts everything the loading screen showed, which would close a
 * menu opened in the meantime. For a recording the dashboard data doesn't have,
 * the two show their own.
 *
 * The outer element is the page area: the container that decides between tabs
 * and the AI panel, and the box the panel and its button are placed in. An open
 * panel takes its width from the column beside it, so it covers nothing.
 */
export default function RecordingLayout({ children }: { children: ReactNode }) {
  const { id } = useParams<{ id: string }>();
  const { recordings } = useUserData();
  const { panelOpen, panelWidth } = useLayoutPreference().layout;
  const known = recordings.some((r) => r.id === id);

  return (
    <div
      data-recording-area
      // A drag changes --panel-width here directly, so that nothing renders again meanwhile.
      style={{ "--panel-width": `${panelWidth}px`, "--panel": PANEL_CSS_WIDTH } as CSSProperties}
      className="relative h-full overflow-clip [container-type:inline-size]"
    >
      <div className={cn("h-full overflow-y-auto", panelOpen && "wide-page:mr-[var(--panel)]")}>
        {/* At least as tall as the space for it, so that the frame can fill the rest. */}
        <div className="mx-auto flex min-h-full max-w-6xl flex-col p-4 md:p-8">
          {known && <RecordingBreadcrumbs recordingId={id} />}
          {children}
        </div>
      </div>
    </div>
  );
}
