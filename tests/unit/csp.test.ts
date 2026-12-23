import { describe, expect, it } from "vitest";
import { buildCsp } from "@/lib/csp";

const csp = (options: { isDev: boolean; isHttps: boolean }) => buildCsp({ nonce: "n", supabaseUrl: "https://db.example", ...options });

describe("buildCsp", () => {
  it("upgrades requests in production over HTTPS only", () => {
    expect(csp({ isDev: false, isHttps: true })).toContain("upgrade-insecure-requests");
    expect(csp({ isDev: false, isHttps: false })).not.toContain("upgrade-insecure-requests");
    expect(csp({ isDev: true, isHttps: true })).not.toContain("upgrade-insecure-requests");
  });
});
