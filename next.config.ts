import type { NextConfig } from "next";

/**
 * Static security headers for every response. The Content-Security-Policy
 * needs a per-request nonce, so it's set in src/proxy.ts.
 */
const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // The live recording session needs the microphone; nothing else does.
  { key: "Permissions-Policy", value: "microphone=(self), camera=(), geolocation=(), payment=(), usb=()" },
];

const nextConfig: NextConfig = {
  // The E2E suite builds into its own folder, so it can run while `pnpm dev`
  // is open (Next allows one dev server per build folder).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  poweredByHeader: false,
  reactStrictMode: true,
  typedRoutes: true,
  // Keeps the dev-mode badge out of the visual regression screenshots.
  devIndicators: false,
  // Don't let `next dev` write an AGENTS.md into the repo.
  agentRules: false,
  experimental: {
    // Room for a long lecture's transcript chunks in finalizeRecording.
    serverActions: { bodySizeLimit: "2mb" },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
