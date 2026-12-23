"use client";

import { useEffect, useState } from "react";
import type { Route } from "next";
import { NativeFullScreen } from "@nextshell/web";
import { useNavigation } from "@/context/NavigationContext";
import { useUserData } from "@/context/UserDataContext";
import { folderOfRecording } from "@/lib/folder-tree";
import { endLiveSession, useLiveSession } from "@/lib/live-session";
import { recordingApi } from "@/lib/recording/serverApi";
import { folderHref } from "@/lib/routes";
import { RecordingSession } from "@/components/recordings/RecordingSession";

/**
 * The live recording session (full screen; AppShell leaves out the sidebar here).
 *
 * The session (a new or resumed recording) is handed over in memory by the
 * dashboard. Opening /recording any other way, or reloading it, has no
 * session, so it goes back to the dashboard.
 */
export default function RecordingPage() {
  const { navigate } = useNavigation();
  const { recordings, folderTree, refreshDashboard } = useUserData();
  const live = useLiveSession();
  // Kept for the life of the page, so the screen stays up while navigating away after Stop & Save.
  const [session] = useState(live);

  useEffect(() => {
    if (!session) navigate("/", { replace: true });
  }, [session, navigate]);

  if (!session) return null;

  const leaveFor = (href: Route) => {
    endLiveSession();
    // Replaces the leave guard's history entry (see useLeaveGuard).
    navigate(href, { replace: true });
    void refreshDashboard();
  };

  return (
    <>
      <NativeFullScreen />
      <RecordingSession
        title={session.title}
        language={session.language}
        recordingId={session.recordingId}
        resume={session.resume}
        onUpload={recordingApi.append}
        onUploadMarks={recordingApi.addMarks}
        onHeartbeat={recordingApi.heartbeat}
        onSave={recordingApi.finalize}
        onSaved={() => leaveFor(folderHref(folderOfRecording(folderTree, recordings, session.recordingId)))}
        onExit={() => leaveFor("/")}
      />
    </>
  );
}
