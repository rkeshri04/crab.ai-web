"use client";

import { LoadingStatus } from "@/components/loading/LoadingStatus";
import { DashboardScreen } from "../DashboardScreen";

/** The dashboard as the browser already has it, while the server answers. Its actions wait for the real page. */
export default function HomeLoading() {
  return (
    <>
      <LoadingStatus>Loading your dashboard…</LoadingStatus>
      <DashboardScreen folderId={null} pending />
    </>
  );
}
