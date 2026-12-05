import { PageFrame } from "@/components/layout/PageFrame";
import { TrashHeader } from "@/components/trash/TrashHeader";

export default function TrashLoading() {
  return (
    <PageFrame className="max-w-4xl" header={<TrashHeader />}>
      <p role="status" className="text-muted-foreground">
        Loading Trash…
      </p>
    </PageFrame>
  );
}
