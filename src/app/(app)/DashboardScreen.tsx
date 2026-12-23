"use client";

import { useState } from "react";
import { Dashboard } from "@/components/dashboard/Dashboard";
import { MissingFolder } from "@/components/folder/MissingFolder";
import { AppSpeechDialog } from "@/components/recordings/AppSpeechDialog";
import { NewRecordingModal } from "@/components/recordings/NewRecordingModal";
import { OfflineSpeechDialog } from "@/components/recordings/OfflineSpeechDialog";
import { UnfinishedRecordings } from "@/components/recordings/UnfinishedRecordings";
import { useNavigation } from "@/context/NavigationContext";
import { useRecovery } from "@/context/RecoveryContext";
import { useUserData } from "@/context/UserDataContext";
import { startLiveSession } from "@/lib/live-session";
import type { LiveLanguage } from "@/lib/recording/speechApi";
import { useAppSpeechOffer } from "@/lib/recording/useAppSpeechOffer";
import { useOfflineSpeechOffer } from "@/lib/recording/useOfflineSpeechOffer";
import { DEFAULT_LANGUAGE } from "@/lib/utils";
import type { NewRecordingInput } from "@/lib/validation";
import { createFolder } from "@/server/actions/folders";
import { createRecording } from "@/server/actions/recordings";

interface DashboardScreenProps {
  /** The open folder; null at "/". */
  folderId: string | null;
  /** The page is still loading: show it, but hold back the actions. */
  pending?: boolean;
}

/** The dashboard, at "/" or inside a folder, wired to the router and the Server Actions. */
export function DashboardScreen({ folderId, pending }: DashboardScreenProps) {
  const { navigate } = useNavigation();
  const { profile, recordings, folderTree, refreshDashboard } = useUserData();
  const recovery = useRecovery();
  const [isNewRecordingOpen, setIsNewRecordingOpen] = useState(false);
  const appSpeech = useAppSpeechOffer();
  const offlineSpeech = useOfflineSpeechOffer();

  /** Creates a folder in the open one. Resolves with the error to show, or null. */
  const handleCreateFolder = async (name: string) => {
    const result = await createFolder({ name, parentId: folderId });
    if (result.error !== undefined) return result.error;
    await refreshDashboard();
    return null;
  };

  /** Creates a recording and opens the live session. Resolves with the error to show, or null. */
  const handleStartRecording = async (input: NewRecordingInput) => {
    // Asked first, so that no recording runs behind the question.
    const inApp = await appSpeech.prepare(input.language as LiveLanguage);
    if (!inApp) await offlineSpeech.offer(input.language as LiveLanguage);
    const result = await createRecording(input);
    if (result.error !== undefined) {
      // The folder may have been deleted elsewhere: bring the picker up to date.
      void refreshDashboard();
      return result.error;
    }
    startLiveSession({ recordingId: result.data.id, title: input.title, language: input.language, inApp });
    navigate("/recording", { samePage: true });
    void refreshDashboard();
    return null;
  };

  // The server has checked the folder, so the data held here is out of date: it
  // was made, or deleted, somewhere else since it was read.
  if (folderId !== null && !folderTree.byId.has(folderId)) return <MissingFolder />;

  return (
    <>
      <Dashboard
        folderId={folderId}
        pending={pending}
        recordings={recordings}
        onNewRecording={() => setIsNewRecordingOpen(true)}
        onCreateFolder={handleCreateFolder}
        notice={
          <UnfinishedRecordings
            recordings={recovery.unfinished}
            pendingId={recovery.pendingId}
            pendingAction={recovery.pendingAction}
            error={recovery.error}
            disabled={pending}
            onResume={recovery.resume}
            onFinish={recovery.finish}
          />
        }
      />
      <NewRecordingModal
        open={isNewRecordingOpen}
        onClose={() => setIsNewRecordingOpen(false)}
        folderTree={folderTree}
        currentFolderId={folderId}
        defaultLanguage={profile?.defaultLanguage ?? DEFAULT_LANGUAGE}
        onStart={handleStartRecording}
      />
      <AppSpeechDialog {...appSpeech.dialog} />
      <OfflineSpeechDialog {...offlineSpeech.dialog} />
    </>
  );
}
