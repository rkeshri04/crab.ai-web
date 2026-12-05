import { notFound } from "next/navigation";
import { idSchema } from "@/lib/validation";
import { findFolderId } from "@/server/queries";
import { DashboardScreen } from "../../DashboardScreen";

/**
 * "/f/[id]": the dashboard inside a folder. Its data comes from the (app)
 * layout; the server only checks that the folder is the caller's. An unknown id,
 * or someone else's folder, shows the 404 page instead.
 */
export default async function FolderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!idSchema.safeParse(id).success) notFound();

  const folderId = await findFolderId(id);
  if (!folderId) notFound();

  return <DashboardScreen key={folderId} folderId={folderId} />;
}
