import { createHash } from "node:crypto";
import { NativeScript } from "@nextshell/web";
import { describe, expect, it, vi } from "vitest";
import { buildCsp, NATIVE_SCRIPT_HASH } from "@/lib/csp";

// The package's links need Next.js's bundler; only its script is of interest here.
vi.mock("next/link", () => ({ default: () => null }));

const csp = (options: { isDev: boolean; isHttps: boolean }) => buildCsp({ nonce: "n", supabaseUrl: "https://db.example", ...options });

describe("buildCsp", () => {
  it("allows the script of the installed @nextshell/web", () => {
    const script = NativeScript().props.dangerouslySetInnerHTML.__html;
    expect(NATIVE_SCRIPT_HASH).toBe(`sha256-${createHash("sha256").update(script).digest("base64")}`);
    expect(csp({ isDev: false, isHttps: true })).toContain(`'${NATIVE_SCRIPT_HASH}'`);
  });

  it("upgrades requests in production over HTTPS only", () => {
    expect(csp({ isDev: false, isHttps: true })).toContain("upgrade-insecure-requests");
    expect(csp({ isDev: false, isHttps: false })).not.toContain("upgrade-insecure-requests");
    expect(csp({ isDev: true, isHttps: true })).not.toContain("upgrade-insecure-requests");
  });
});
