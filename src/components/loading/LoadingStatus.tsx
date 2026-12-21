/** What a screen reader hears from a loading screen, whose skeletons are hidden from it. One per screen. */
export function LoadingStatus({ children }: { children: string }) {
  return (
    <p role="status" className="sr-only">
      {children}
    </p>
  );
}
