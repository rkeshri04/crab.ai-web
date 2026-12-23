import type { Metadata, Viewport } from "next";
import { DM_Sans } from "next/font/google";
import { headers } from "next/headers";
import { NativeProvider, NativeScript, NativeSession, NativeTheme } from "@nextshell/web";
import favicon from "@/assets/icons/crab-logo/logo.svg";
import { AuthProvider } from "@/components/auth/AuthProvider";
import { ThemeSync } from "@/components/theme/ThemeSync";
import { SIGNED_IN_ATTRIBUTE, THEME_SCRIPT } from "@/lib/theme";
import { getCurrentUser } from "@/server/auth";
import "./globals.css";
// After globals.css, whose colours it replaces.
import "./themes.css";

// DM Sans (variable optical size and weight, with italics), self-hosted by next/font: no request to Google at runtime,
// which also keeps the Content-Security-Policy strict.
const dmSans = DM_Sans({
  subsets: ["latin"],
  axes: ["opsz"],
  style: ["normal", "italic"],
  display: "swap",
  variable: "--font-dm-sans",
});

export const metadata: Metadata = {
  title: "Crab.ai",
  description: "A single AI workflow for lecture transcription, note-taking, and study sessions.",
  icons: { icon: { url: favicon.src, type: "image/svg+xml", sizes: "any" } },
};

// The on-screen keyboard shrinks the page, so bottom sheets stay above it.
export const viewport: Viewport = { interactiveWidget: "resizes-content" };

// Every page is rendered per request: the CSP nonce (src/proxy.ts) and the
// session cookie are both per request.
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    // The theme script changes the class before React reads it, and only looks up a choice for a signed-in user.
    <html lang="en" className={dmSans.variable} {...{ [SIGNED_IN_ATTRIBUTE]: user ? "" : undefined }} suppressHydrationWarning>
      <head>
        {/* Browsers hide a nonce once read, which would look like a mismatch. */}
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <NativeScript nonce={nonce} />
      </head>
      <body>
        <ThemeSync signedIn={user !== null} />
        <NativeProvider>
          <NativeSession signedIn={user !== null} />
          <NativeTheme background="hsl(var(--background))" text="hsl(var(--foreground))" tint="hsl(var(--primary-text))" />
          <AuthProvider initialUser={user}>{children}</AuthProvider>
        </NativeProvider>
      </body>
    </html>
  );
}
