import { loadTrash } from "@/server/queries";
import { TrashScreen } from "./TrashScreen";

/** "/trash": what was deleted, read on the server. */
export default async function TrashPage() {
  const { data, error } = await loadTrash();
  return <TrashScreen entries={data} loadError={error} />;
}
