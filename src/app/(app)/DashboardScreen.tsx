"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Dashboard } from "@/components/dashboard/Dashboard";
import { MissingFolder } from "@/components/folder/MissingFolder";
import { NewRecordingModal } from "@/components/recordings/NewRecordingModal";
import { UnfinishedRecordings } from "@/components/recordings/UnfinishedRecordings";
import { useRecovery } from "@/context/RecoveryContext";
import { useUserData } from "@/context/UserDataContext";
import { startLiveSession } from "@/lib/live-session";
import { recordingHref } from "@/lib/routes";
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
  const router = useRouter();
  const { recordings, folderTree, refreshDashboard } = useUserData();
  const recovery = useRecovery();
  const [isNewRecordingOpen, setIsNewRecordingOpen] = useState(false);
  const [isCreatingRecording, setIsCreatingRecording] = useState(false);

  /** Creates a folder in the open one. Resolves with the error to show, or null. */
  const handleCreateFolder = async (name: string) => {
    const result = await createFolder({ name, parentId: folderId });
    if (result.error !== undefined) return result.error;
    await refreshDashboard();
    return null;
  };

  const handleStartRecording = async (title: string, language: string) => {
    if (isCreatingRecording) return;
    setIsCreatingRecording(true);
    try {
      const result = await createRecording({ title, language, folderId });
      if (result.error !== undefined) throw new Error(result.error);

      startLiveSession({ recordingId: result.data.id, title, language });
      setIsNewRecordingOpen(false);
      router.push("/recording");
      await refreshDashboard();
    } catch (error) {
      // The modal stays open and nothing else changes.
      console.error("Failed to start recording:", error);
    } finally {
      setIsCreatingRecording(false);
    }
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
        onSelectRecording={(id) => router.push(recordingHref(id))}
        onCreateFolder={handleCreateFolder}
        notice={
          <UnfinishedRecordings
            recordings={recovery.unfinished}
            pendingId={recovery.pendingId}
            error={recovery.error}
            onResume={recovery.resume}
            onFinish={recovery.finish}
          />
        }
      />
      <NewRecordingModal open={isNewRecordingOpen} onOpenChange={setIsNewRecordingOpen} onStart={handleStartRecording} />
    </>
  );
}
