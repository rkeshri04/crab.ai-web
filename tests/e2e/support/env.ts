import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

// Optional gitignored file with E2E_* settings (e.g. a dev project's keys).
const E2E_ENV_FILE = path.join(import.meta.dirname, "..", "..", "..", ".env.e2e.local");
if (existsSync(E2E_ENV_FILE)) process.loadEnvFile(E2E_ENV_FILE);

/**
 * Resolves which Supabase the E2E tests talk to.
 *
 * Default: the LOCAL stack from `supabase start` (read via `supabase status`).
 * The tests create and delete users and rows, so they refuse to run against
 * a non-local URL unless E2E_ALLOW_REMOTE=1 is set explicitly. Only do that
 * for a disposable staging project, never production.
 *
 * Override with E2E_SUPABASE_URL / E2E_SUPABASE_PUBLISHABLE_KEY / E2E_SUPABASE_SECRET_KEY.
 */
export interface SupabaseTestEnv {
  url: string;
  publishableKey: string;
  secretKey: string;
}

// supabase/config.toml still uses the pre-3.x `[inbucket]` section, which CLI 3.x rejects,
// so the fallback below pins the last 2.x release.
const SUPABASE_CLI_FALLBACK = "pnpm dlx supabase@2.122.1";

function readLocalStatus(): Record<string, string> {
  let out: string | undefined;
  for (const cmd of ["supabase", SUPABASE_CLI_FALLBACK]) {
    try {
      out = execSync(`${cmd} status -o env`, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
      break;
    } catch {
      // try the next one
    }
  }
  if (out === undefined) {
    throw new Error(
      "Local Supabase is not running. Start it with `pnpm dlx supabase@2.122.1 start` (requires Docker), " +
        "or set E2E_SUPABASE_URL / E2E_SUPABASE_PUBLISHABLE_KEY / E2E_SUPABASE_SECRET_KEY.",
    );
  }
  const vars: Record<string, string> = {};
  for (const line of out.split("\n")) {
    const m = line.match(/^([A-Z_]+)="?(.*?)"?$/);
    if (m) vars[m[1]] = m[2];
  }
  return vars;
}

export function resolveSupabase(): SupabaseTestEnv {
  let url = process.env.E2E_SUPABASE_URL;
  let publishableKey = process.env.E2E_SUPABASE_PUBLISHABLE_KEY;
  let secretKey = process.env.E2E_SUPABASE_SECRET_KEY;

  if (!url || !publishableKey || !secretKey) {
    const s = readLocalStatus();
    url ??= s.API_URL;
    publishableKey ??= s.PUBLISHABLE_KEY || s.ANON_KEY;
    secretKey ??= s.SECRET_KEY || s.SERVICE_ROLE_KEY;
  }
  if (!url || !publishableKey || !secretKey) {
    throw new Error("Could not resolve Supabase URL/keys for E2E tests.");
  }

  const host = new URL(url).hostname;
  const isLocal = host === "127.0.0.1" || host === "localhost";
  if (!isLocal && process.env.E2E_ALLOW_REMOTE !== "1") {
    throw new Error(
      `Refusing to run E2E tests against ${host}: they create and delete data. ` +
        "Use local Supabase, or set E2E_ALLOW_REMOTE=1 for a disposable staging project (never production).",
    );
  }

  // Cache for Playwright workers (they inherit process.env).
  process.env.E2E_SUPABASE_URL = url;
  process.env.E2E_SUPABASE_PUBLISHABLE_KEY = publishableKey;
  process.env.E2E_SUPABASE_SECRET_KEY = secretKey;
  return { url, publishableKey, secretKey };
}

/** True when the suite runs against a hosted (non-local) Supabase project. */
export const isRemote = (() => {
  const u = process.env.E2E_SUPABASE_URL;
  if (!u) return false;
  const host = new URL(u).hostname;
  return host !== "127.0.0.1" && host !== "localhost";
})();

/** The local stand-in for the AI worker (tests/e2e/support/ai-stub.mjs). */
export const AI_STUB_PORT = 5180;
export const AI_STUB_SECRET = "e2e-ai-stub-secret-not-a-real-secret-0000";
