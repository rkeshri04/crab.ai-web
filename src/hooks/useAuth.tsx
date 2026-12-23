"use client";

import { createContext, useContext } from "react";
import type { User } from "@supabase/supabase-js";
import type { PasswordChanged } from "@/lib/passwords";

/**
 * The signed-in user, as the UI needs it: built from verified JWT claims on
 * the server (src/server/auth.ts). A full Supabase `User` fits too.
 */
export type AuthUser = Pick<User, "id" | "email" | "user_metadata" | "app_metadata">;

export interface AuthContextType {
  user: AuthUser | null;
  /** Resolves only once the browser has left for Google, so what started it stays busy. */
  signInWithGoogle: () => Promise<void>;
  /** Resolves once the dashboard is on screen. Throws an Error with a user-facing message when sign-in fails. */
  signInWithEmail: (email: string, password: string) => Promise<void>;
  /** Throws an Error with a user-facing message when sign-up fails. */
  signUpWithEmail: (email: string, password: string) => Promise<void>;
  /** Emails a link to set a new password. Throws the Supabase error; see publicResetError(). */
  requestPasswordReset: (email: string) => Promise<void>;
  /** Signed in: replaces the password. Throws an Error with a user-facing message when it can't. */
  changePassword: (input: { current: string; password: string; repeat: string }) => Promise<PasswordChanged>;
  /**
   * For the token of a reset email: returns the function that saves the new
   * password, which never signs in. It throws as changePassword does.
   */
  startPasswordReset: (tokenHash: string) => (input: { password: string; repeat: string }) => Promise<PasswordChanged>;
  /** Resolves once the landing page is on screen. */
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
