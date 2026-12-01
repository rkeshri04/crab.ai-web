import { notFound } from "next/navigation";
import { idSchema } from "@/lib/validation";
import { getRecordingDetail } from "@/server/queries";
import { RecordingDetailScreen } from "./RecordingDetailScreen";

/**
 * "/r/[id]": a recording's full transcript and AI conversation, read on the
 * server. An unknown id, or someone else's recording, shows the 404 page
 * instead.
 */
export default async function RecordingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!idSchema.safeParse(id).success) notFound();

  const detail = await getRecordingDetail(id);
  if (!detail) notFound();

  return <RecordingDetailScreen key={detail.recording.id} {...detail} />;
}
