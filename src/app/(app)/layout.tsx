import { ChatAnswersProvider } from "@/components/data/ChatAnswersProvider";
import { ChatListProvider } from "@/components/data/ChatListProvider";
import { RecoveryProvider } from "@/components/data/RecoveryProvider";
import { UserDataProvider } from "@/components/data/UserDataProvider";
import { AppShell } from "@/components/layout/AppShell";
import { NavigationProvider } from "@/components/layout/NavigationProvider";
import { LandingPage } from "@/components/landing/LandingPage";
import { getCurrentUser } from "@/server/auth";
import { loadChats, loadDashboard, loadProfile } from "@/server/queries";

/**
 * Saving a recording (Stop & Save, or recovery) starts its summary in the
 * background (after() in the finalizeRecording action), which runs under the
 * time limit of the page that saved it.
 */
export const maxDuration = 300;

/**
 * The signed-in app (/, /chat, /c/[id], /f/[id], /r/[id], /settings, /recording). Logged-out visitors
 * get the landing page at "/" (src/proxy.ts has already redirected them away
 * from the other pages).
 *
 * Signed in: folders, recordings, the first page of chats and the user's settings
 * are read here, on the server, and seed the client data providers. This layout stays mounted
 * across client navigations, so the data is read once per page load.
 */
export default async function AppGroupLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) return <LandingPage />;

  const [dashboard, chats, settings] = await Promise.all([loadDashboard(), loadChats(), loadProfile()]);
  return (
    // Keyed by user: if another tab signs in as someone else, the data starts over.
    <UserDataProvider key={user.id} initialData={dashboard.data} initialError={dashboard.error} initialSettings={settings}>
      <ChatListProvider initialData={chats.data} initialError={chats.error}>
        <ChatAnswersProvider>
          <NavigationProvider>
            <RecoveryProvider>
              <AppShell>{children}</AppShell>
            </RecoveryProvider>
          </NavigationProvider>
        </ChatAnswersProvider>
      </ChatListProvider>
    </UserDataProvider>
  );
}
