/** Full screen, as the live session is: AppShell leaves out the sidebar at /recording. */
export default function RecordingSessionLoading() {
  return (
    <p role="status" className="flex min-h-dvh items-center justify-center bg-background text-muted-foreground">
      Starting…
    </p>
  );
}
