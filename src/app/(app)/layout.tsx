import { UserDataProvider } from "@/components/data/UserDataProvider";
import { AppShell } from "@/components/layout/AppShell";
import { LandingPage } from "@/components/landing/LandingPage";
import { getCurrentUser } from "@/server/auth";
import { loadDashboard } from "@/server/queries";

/**
 * The signed-in app (/, /r/[id], /settings, /recording). Logged-out visitors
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
      <AppShell>{children}</AppShell>
    </UserDataProvider>
  );
}
