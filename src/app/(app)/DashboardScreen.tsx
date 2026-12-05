"use client";

import { useState } from "react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { NewRecordingModal } from "@/components/recordings/NewRecordingModal";
import { UnfinishedRecordings } from "@/components/recordings/UnfinishedRecordings";
import { useRecovery } from "@/context/RecoveryContext";
import { useUserData } from "@/context/UserDataContext";
import { startLiveSession } from "@/lib/live-session";
import { Dashboard } from "@/components/dashboard/Dashboard";
import { createFolder } from "@/server/actions/folders";
import { createRecording } from "@/server/actions/recordings";

/** The dashboard, wired to the router and the Server Actions. */
export function DashboardScreen() {
  const router = useRouter();
  const { recordings, selectedFolderId, refreshDashboard } = useUserData();
  const recovery = useRecovery();
  const [isNewRecordingOpen, setIsNewRecordingOpen] = useState(false);
  const [isCreatingRecording, setIsCreatingRecording] = useState(false);

  const handleCreateFolder = async (name: string) => {
    const result = await createFolder({ name, parentId: null });
    if (result.error !== undefined) throw new Error(result.error);
  };

  const handleStartRecording = async (title: string, language: string, folderId?: string | null) => {
    if (isCreatingRecording) return;
    setIsCreatingRecording(true);
    try {
      const result = await createRecording({ title, language, folderId: folderId ?? selectedFolderId ?? null });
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

  return (
    <>
      <Dashboard
        recordings={recordings}
        onNewRecording={() => setIsNewRecordingOpen(true)}
        onSelectRecording={(id) => router.push(`/r/${encodeURIComponent(id)}` as Route)}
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
      <NewRecordingModal
        open={isNewRecordingOpen}
        onOpenChange={setIsNewRecordingOpen}
        onStart={handleStartRecording}
        selectedFolderId={selectedFolderId}
      />
    </>
  );
}
