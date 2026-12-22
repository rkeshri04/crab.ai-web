"use client";

import type { ReactNode } from "react";
import { useParams } from "next/navigation";
import { RecordingBreadcrumbs } from "@/components/folder/RecordingBreadcrumbs";
import { useUserData } from "@/context/UserDataContext";

/**
 * Around a recording and its loading screen. The breadcrumbs are here because
 * the page remounts everything the loading screen showed, which would close a
 * menu opened in the meantime. For a recording the dashboard data doesn't have,
 * the two show their own.
 */
export default function RecordingLayout({ children }: { children: ReactNode }) {
  const { id } = useParams<{ id: string }>();
  const { recordings } = useUserData();
  const known = recordings.some((r) => r.id === id);

  return (
    // At least as tall as the space for it, so that a narrow page's tabs can fill the rest.
    <div className="flex min-h-full flex-col p-4 md:p-8 max-w-6xl mx-auto [container-type:inline-size]">
      {known && <RecordingBreadcrumbs recordingId={id} />}
      {children}
    </div>
  );
}
