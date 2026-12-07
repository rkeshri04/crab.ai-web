"use client";

import { AccountSettings } from "@/components/settings/PlaceholderSettings";
import { useUserData } from "@/context/UserDataContext";
import { useAuth } from "@/hooks/useAuth";
import { getUserName } from "@/lib/utils";

export function AccountSection() {
  const { user } = useAuth();
  const { profile } = useUserData();
  return <AccountSettings name={getUserName(user, profile)} email={user?.email ?? ""} />;
}
