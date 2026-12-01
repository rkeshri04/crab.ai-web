"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useUserData } from "@/context/UserDataContext";
import { endLiveSession, useLiveSession } from "@/lib/live-session";
import { finalizeRecording } from "@/server/actions/recordings";
import { RecordingSession } from "@/components/recordings/RecordingSession";

/**
 * The live recording session (full screen; AppShell leaves out the sidebar here).
 *
 * The session (recording id, title, language) is handed over in memory by the
 * dashboard. Opening /recording any other way, or reloading it, has no
 * session, so it goes back to the dashboard.
 */
export default function RecordingPage() {
  const router = useRouter();
  const { refreshDashboard } = useUserData();
  const live = useLiveSession();
  // Kept for the life of the page, so the screen stays up while navigating away after Stop & Save.
  const [session] = useState(live);

  useEffect(() => {
    if (!session) router.replace("/");
  }, [session, router]);

  if (!session) return null;

  return (
    <RecordingSession
      title={session.title}
      language={session.language}
      recordingId={session.recordingId}
      onSave={async (input) => {
        const result = await finalizeRecording(input);
        if (result.error !== undefined) throw new Error(result.error);
      }}
      onStop={() => {
        endLiveSession();
        router.push("/");
        void refreshDashboard();
      }}
    />
  );
}
