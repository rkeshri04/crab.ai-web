import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The real Supabase library runs against a fake network, to see all it does with the session.
const cookies = vi.fn();
vi.mock("next/headers", () => ({ cookies }));
vi.mock("server-only", () => ({}));
vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://supabase.test");
vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
const fetchMock = vi.fn<typeof fetch>();
vi.stubGlobal("fetch", fetchMock);
const { GET } = await import("@/app/auth/confirm/route");

const SESSION = { access_token: "secret-access", refresh_token: "secret-refresh", token_type: "bearer", expires_in: 3600, user: { id: "user-1" } };
const asked = () => fetchMock.mock.calls.map(([url]) => String(url).replace("https://supabase.test", ""));
const open = (query: string) => GET(new NextRequest(`https://app.test/auth/confirm${query}`));
const follow = async (query: string) => (await open(query)).headers.get("location");

beforeEach(() => {
  cookies.mockReset();
  fetchMock.mockReset().mockImplementation(async (url) =>
    String(url).includes("/verify") ? Response.json(SESSION) : new Response(null, { status: 204 }),
  );
});

describe("/auth/confirm", () => {
  it.each(["email", "signup"])("confirms a %s link, ends the session it opened and signs nobody in", async (type) => {
    const response = await open(`?token_hash=abc&type=${type}`);
    expect(response.headers.get("location")).toBe("https://app.test/?confirmed");
    expect(asked()).toEqual(["/auth/v1/verify", "/auth/v1/logout?scope=local"]);
    // The session never reaches the browser, and the browser's own is never read.
    expect(cookies).not.toHaveBeenCalled();
    expect(JSON.stringify([...response.headers])).not.toContain("secret-");
  });

  it("leaves the code of a default-template link unused", async () => {
    await expect(follow("?code=abc")).resolves.toBe("https://app.test/?confirmed");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(cookies).not.toHaveBeenCalled();
  });

  it("passes a reset token on without spending it, so clicking the link signs nobody in", async () => {
    await expect(follow("?token_hash=abc&type=recovery")).resolves.toBe("https://app.test/reset-password?token_hash=abc");
    // As an email sent with a `next` would arrive.
    await expect(follow("?token_hash=abc&type=recovery&next=/settings")).resolves.toBe("https://app.test/reset-password?token_hash=abc");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("says so when a confirmation link has expired or was used", async () => {
    fetchMock.mockImplementation(async () => Response.json({ code: "otp_expired", msg: "expired" }, { status: 403 }));
    await expect(follow("?token_hash=abc&type=email")).resolves.toBe("https://app.test/auth/link-error");
    expect(asked()).toEqual(["/auth/v1/verify"]);
  });

  it("accepts no other kind of link, nor one with nothing in it", async () => {
    for (const type of ["magiclink", "invite", "email_change", "sms"]) {
      await expect(follow(`?token_hash=abc&type=${type}`)).resolves.toBe("https://app.test/auth/link-error");
    }
    await expect(follow("?error=access_denied&error_code=otp_expired")).resolves.toBe("https://app.test/auth/link-error");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("takes no destination from the link", async () => {
    await expect(follow("?token_hash=abc&type=email&next=%2F..%2F%2Fevil.test")).resolves.toBe("https://app.test/?confirmed");
  });
});
