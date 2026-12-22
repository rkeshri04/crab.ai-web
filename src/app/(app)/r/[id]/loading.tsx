"use client";

import { useParams } from "next/navigation";
import { RecordingSkeleton } from "@/components/loading/RecordingSkeleton";
import { assistantPlaceholder, RecordingDetailView, transcriptPlaceholder } from "@/components/recordings/PastRecording/RecordingDetailView";
import { useUserData } from "@/context/UserDataContext";

/**
 * Shown while the server reads a recording: the title and details the dashboard
 * already has, with the transcript and the assistant still to come, or a
 * skeleton of it all if the dashboard doesn't have this recording.
 */
export default function RecordingLoading() {
  const { id } = useParams<{ id: string }>();
  const { recordings } = useUserData();
  const recording = recordings.find((r) => r.id === id);
  if (!recording) return <RecordingSkeleton />;

  return <RecordingDetailView recording={recording} tab="transcript" transcript={transcriptPlaceholder} assistant={assistantPlaceholder} />;
}
