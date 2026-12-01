import { ReactNode } from "react";
import { Sidebar, type SidebarView } from "./Sidebar";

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

export function AppLayout({ children, recordings, activeView, activeRecordingId, onNavigate }: AppLayoutProps) {
  return (
    <div className="flex min-h-screen">
      <Sidebar 
        recordings={recordings}
        activeView={activeView}
        activeRecordingId={activeRecordingId}
        onNavigate={onNavigate}
      />
      <main className="flex-1 bg-background dotted-background overflow-auto">
        {children}
      </main>
    </div>
  );
}
