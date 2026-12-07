"use client";

import { useCallback, useEffect, useRef } from "react";

/**
 * Cloudflare Turnstile, invisible: no widget is shown unless Cloudflare decides
 * it needs the visitor to click. Tokens are produced on demand (`getToken()`
 * right before each sign-in or sign-up) and verified by Supabase Auth, which
 * holds the Turnstile secret.
 *
 * The script is loaded by our own (nonce'd) bundle, which the CSP's
 * 'strict-dynamic' allows.
 */

type Turnstile = {
  render(el: HTMLElement, options: Record<string, unknown>): string;
  execute(widgetId: string): void;
  reset(widgetId: string): void;
  remove(widgetId: string): void;
};
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const TOKEN_TIMEOUT_MS = 120_000;
let scriptPromise: Promise<Turnstile> | null = null;

function loadTurnstile(): Promise<Turnstile> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  scriptPromise ??= new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("Turnstile failed to load.")));
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error("Couldn't load the bot check. Check your connection and try again."));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

export function useTurnstile(siteKey: string | undefined) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widget = useRef<{ turnstile: Turnstile; id: string } | null>(null);
  const pending = useRef<{ resolve: (t: string) => void; reject: (e: Error) => void } | null>(null);

  useEffect(() => {
    if (!siteKey || !containerRef.current) return;
    const container = containerRef.current;
    let cancelled = false;
    loadTurnstile()
      .then((turnstile) => {
        if (cancelled) return;
        const id = turnstile.render(container, {
          sitekey: siteKey,
          appearance: "interaction-only",
          // The app's theme, which may differ from the system's.
          theme: document.documentElement.classList.contains("dark") ? "dark" : "light",
          execution: "execute",
          callback: (token: string) => pending.current?.resolve(token),
          "error-callback": () => pending.current?.reject(new Error("Bot check failed. Please try again.")),
          "expired-callback": () => turnstile.reset(id),
        });
        widget.current = { turnstile, id };
      })
      .catch(() => {
        // Reported to the user by getToken() on submit.
      });
    return () => {
      cancelled = true;
      if (widget.current) widget.current.turnstile.remove(widget.current.id);
      widget.current = null;
    };
  }, [siteKey]);

  /** A fresh single-use token, or undefined when Turnstile is disabled. */
  const getToken = useCallback(async (): Promise<string | undefined> => {
    if (!siteKey) return undefined;
    const turnstile = await loadTurnstile();
    const current = widget.current;
    if (!current) throw new Error("The bot check isn't ready yet. Please try again.");
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("The bot check timed out. Please try again.")), TOKEN_TIMEOUT_MS);
      pending.current = {
        resolve: (t) => (clearTimeout(timer), (pending.current = null), resolve(t)),
        reject: (e) => (clearTimeout(timer), (pending.current = null), reject(e)),
      };
      turnstile.reset(current.id);
      turnstile.execute(current.id);
    });
  }, [siteKey]);

  return { containerRef, getToken };
}
