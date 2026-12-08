import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

const exchangeCodeForSession = vi.fn().mockResolvedValue({ error: null });
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { exchangeCodeForSession } }) }));
const { GET } = await import("@/app/auth/callback/route");

const follow = async (query: string) =>
  (await GET(new NextRequest(`https://app.test/auth/callback${query}`))).headers.get("location");

describe("/auth/callback", () => {
  it("never leads off the site", async () => {
    await expect(follow("?code=abc&next=%2F..%2F%2Fevil.test")).resolves.toBe("https://app.test/");
  });
});
