import { notFound } from "next/navigation";
import { momentFromParam } from "@/lib/routes";
import { idSchema } from "@/lib/validation";
import { getRecordingDetail } from "@/server/queries";
import { RecordingDetailScreen } from "./RecordingDetailScreen";

interface RecordingPageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ t?: string | string[] }>;
}

/**
 * "/r/[id]": a recording's full transcript and AI conversation, read on the
 * server. An unknown id, or someone else's recording, shows the 404 page
 * instead. "?t=754" goes to what was said at that second.
 */
export default async function RecordingPage({ params, searchParams }: RecordingPageProps) {
  const { id } = await params;
  const { t } = await searchParams;
  if (!idSchema.safeParse(id).success) notFound();

  const detail = await getRecordingDetail(id);
  if (!detail) notFound();

  return <RecordingDetailScreen key={detail.recording.id} {...detail} startAt={momentFromParam(t)} />;
}
