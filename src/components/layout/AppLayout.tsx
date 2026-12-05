import { useEffect, useState, type ReactNode } from "react";
import { Menu } from "lucide-react";
import { Brand } from "@/components/layout/Brand";
import { Button } from "@/components/ui/button";
import { Dialog, DialogTitle } from "@/components/ui/dialog";
import { DrawerContent } from "@/components/ui/drawer";
import { Sidebar, type SidebarView } from "./Sidebar";

/** Tailwind's `md` breakpoint: from here up the sidebar is always shown. */
const WIDE_SCREEN = "(min-width: 768px)";

interface Recording {
  id: string;
  title: string;
}

interface AppLayoutProps {
  children: ReactNode;
  recordings: Recording[];
  activeView: string;
  activeRecordingId?: string;
  onNavigate: (view: SidebarView, recordingId?: string) => void;
}

/** The sidebar beside the page; on small screens it opens from a top bar instead. */
export function AppLayout({ children, onNavigate, ...sidebar }: AppLayoutProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  // The menu has no place on a wide screen (a rotated tablet, a resized window).
  useEffect(() => {
    const wide = window.matchMedia(WIDE_SCREEN);
    const closeIfWide = () => wide.matches && setMenuOpen(false);
    wide.addEventListener("change", closeIfWide);
    return () => wide.removeEventListener("change", closeIfWide);
  }, []);

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <header className="sticky top-0 z-40 flex items-center gap-2 border-b border-sidebar-border bg-sidebar px-3 py-2 md:hidden">
        <Button variant="ghost" size="icon" aria-label="Open menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}>
          <Menu className="w-5 h-5" />
        </Button>
        <Brand />
      </header>
      <Sidebar {...sidebar} onNavigate={onNavigate} className="hidden md:flex" />
      <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
        <DrawerContent>
          <DialogTitle className="sr-only">Menu</DialogTitle>
          <Sidebar
            {...sidebar}
            className="h-full"
            onNavigate={(view, recordingId) => {
              setMenuOpen(false);
              onNavigate(view, recordingId);
            }}
          />
        </DrawerContent>
      </Dialog>
      <main className="flex-1 min-w-0 bg-background dotted-background overflow-auto">{children}</main>
    </div>
  );
}
