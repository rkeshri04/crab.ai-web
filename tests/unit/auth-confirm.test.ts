import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const verifyOtp = vi.fn();
const exchangeCodeForSession = vi.fn();
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { verifyOtp, exchangeCodeForSession } }) }));
const { GET } = await import("@/app/auth/confirm/route");

const follow = async (query: string) =>
  (await GET(new NextRequest(`https://app.test/auth/confirm${query}`))).headers.get("location");

beforeEach(() => {
  verifyOtp.mockReset().mockResolvedValue({ error: null });
  exchangeCodeForSession.mockReset().mockResolvedValue({ error: null });
});

describe("/auth/confirm", () => {
  it("passes a reset token on without spending it, so clicking the link signs nobody in", async () => {
    await expect(follow("?token_hash=abc&type=recovery")).resolves.toBe("https://app.test/reset-password?token_hash=abc");
    // As an email sent with a `next` would arrive.
    await expect(follow("?token_hash=abc&type=recovery&next=/settings")).resolves.toBe("https://app.test/reset-password?token_hash=abc");
    expect(verifyOtp).not.toHaveBeenCalled();
    expect(exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it("says so when a confirmation link has expired or was used", async () => {
    verifyOtp.mockResolvedValue({ error: { code: "otp_expired" } });
    await expect(follow("?token_hash=abc&type=email")).resolves.toBe("https://app.test/auth/link-error");
  });

  it("says so for a code from another browser, and for a link with nothing in it", async () => {
    exchangeCodeForSession.mockResolvedValue({ error: { code: "bad_code_verifier" } });
    await expect(follow("?code=abc")).resolves.toBe("https://app.test/auth/link-error");
    await expect(follow("?error=access_denied&error_code=otp_expired")).resolves.toBe("https://app.test/auth/link-error");
    await expect(follow("?token_hash=abc&type=sms")).resolves.toBe("https://app.test/auth/link-error");
  });

  it("never leads off the site", async () => {
    await expect(follow("?token_hash=abc&type=email&next=//evil.test")).resolves.toBe("https://app.test/");
    await expect(follow("?token_hash=abc&type=email&next=%2F..%2F%2Fevil.test")).resolves.toBe("https://app.test/");
  });
});
