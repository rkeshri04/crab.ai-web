"use client";

import { createContext, useContext } from "react";
import type { User } from "@supabase/supabase-js";

/**
 * The signed-in user, as the UI needs it: built from verified JWT claims on
 * the server (src/server/auth.ts). A full Supabase `User` fits too.
 */
export type AuthUser = Pick<User, "id" | "email" | "user_metadata" | "app_metadata">;

export interface AuthContextType {
  user: AuthUser | null;
  loading: boolean;
  signInWithGoogle: () => Promise<void>;
  /** Throws an Error with a user-facing message when sign-in fails. */
  signInWithEmail: (email: string, password: string) => Promise<void>;
  /** Throws an Error with a user-facing message when sign-up fails. */
  signUpWithEmail: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

/** Provided by src/components/auth/AuthProvider.tsx (cookie session, seeded by the server). */
export const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
