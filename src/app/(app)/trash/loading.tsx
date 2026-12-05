import { TrashHeader } from "@/components/trash/TrashHeader";

export default function TrashLoading() {
  return (
    <div className="p-4 md:p-8 max-w-4xl mx-auto">
      <TrashHeader />
      <p role="status" className="text-muted-foreground">
        Loading Trash…
      </p>
    </div>
  );
}
