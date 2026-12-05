import { RecoveryProvider } from "@/components/data/RecoveryProvider";
import { UserDataProvider } from "@/components/data/UserDataProvider";
import { AppShell } from "@/components/layout/AppShell";
import { LandingPage } from "@/components/landing/LandingPage";
import { getCurrentUser } from "@/server/auth";
import { loadDashboard } from "@/server/queries";

/**
 * Saving a recording (Stop & Save, or recovery) starts its summary in the
 * background (after() in the finalizeRecording action), which runs under the
 * time limit of the page that saved it.
 */
export const maxDuration = 300;

/**
 * The signed-in app (/, /f/[id], /r/[id], /settings, /recording). Logged-out visitors
 * get the landing page at "/" (src/proxy.ts has already redirected them away
 * from the other pages).
 *
 * Signed in: folders and recordings are read here, on the server, and seed the
 * client data provider. This layout stays mounted across client navigations,
 * so the data is read once per page load (and on router.refresh()).
 */
export default async function AppGroupLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) return <LandingPage />;

  const { data, error } = await loadDashboard();
  return (
    // Keyed by user: if another tab signs in as someone else, the data starts over.
    <UserDataProvider key={user.id} initialData={data} initialError={error}>
      <RecoveryProvider>
        <AppShell>{children}</AppShell>
      </RecoveryProvider>
    </UserDataProvider>
  );
}
