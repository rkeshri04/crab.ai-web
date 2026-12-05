# Crab.ai web

Crab.ai records lectures and meetings in the browser, transcribes them live, and
lets you ask an AI assistant about each transcript.

- **Live transcription** with the browser's Web Speech API (English, Spanish,
  French, German, Japanese), queued in IndexedDB and uploaded every few seconds
  while recording.
- **Nested folders and recordings** on a dashboard, with the full transcript of each recording.
  Folders can be renamed and moved, and recordings moved between them. Deleted
  folders and recordings stay in Trash for 30 days, from where they can be
  restored.
- **AI assistant** per recording (summaries, action items, free-form questions),
  with the conversation saved.

## Stack

| Part | What |
| --- | --- |
| Frontend and server | Next.js 16 (App Router, React 19, Server Actions, Route Handlers), TypeScript, Tailwind CSS, Radix UI |
| Auth and database | Supabase: Postgres with Row Level Security, cookie sessions via `@supabase/ssr` |
| AI | Cloudflare Worker running Workers AI, called only by the Next.js server |
| Tests | Vitest (unit), Playwright (end-to-end and visual), pgTAP (database) |

## Project structure

For how the pieces connect (request, auth, recording and AI lifecycles), see
[docs/architecture.md](docs/architecture.md).

```
src/
  app/                    Routes (App Router)
    (app)/                Signed-in app: dashboard (/), folder (/f/[id]), recording (/r/[id]),
                          live session (/recording), Trash (/trash), settings
    api/ai/chat/          POST /api/ai/chat, the AI assistant's only entry point
    auth/                 OAuth callback and email-confirmation routes
    design-system/        Dev-only page showing every token and UI component
    globals.css           Design tokens and Tailwind layers
  components/             UI, grouped by feature (dashboard, recordings, layout, ...)
    ui/                   Base components (shadcn/ui style)
  server/                 Server-only code
    actions/              Server Actions (all writes)
    queries.ts            Server-side reads
    ai.ts                 Client for the AI worker
    auth.ts               Current user from verified JWT claims
  lib/                    Shared code: validation schemas, env, CSP, helpers
    supabase/             Supabase clients (browser, server, proxy) and generated types
    recording/            Live transcription and local IndexedDB storage
  proxy.ts                Session refresh, route protection, Content-Security-Policy
supabase/
  migrations/             Database schema (source of truth)
  schema.sql              Read-only snapshot of the full schema
  templates/              Auth email templates
  config.toml             Local Supabase config
workers/ai/               Cloudflare AI worker (index.js, wrangler.toml)
tests/
  unit/                   Vitest: schemas, dashboard transform, AI client, worker
  e2e/                    Playwright specs, fixtures and screenshot baselines
  database/               pgTAP tests for RLS
  vitest.config.ts, playwright.config.ts
docs/
  architecture.md         How everything fits together
```

## Getting started

Requirements: Node 20.12+ and pnpm 10.

```sh
cp .env.example .env    # then fill it in (see below)
pnpm install
pnpm dev                # http://localhost:3000
```

### Environment variables

| Variable | Where it's used | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Browser and server | Supabase → Project Settings → API |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Browser and server | The **publishable** key (`sb_publishable_...`). The app refuses to start with a secret or `service_role` key. |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Browser | Optional invisible CAPTCHA on sign-in and sign-up. Leave empty to disable. |
| `CRAB_AI_WORKER_URL` | Server only | The AI worker's URL (https). |
| `CRAB_AI_WORKER_SECRET` | Server only | Shared secret with the worker, 32+ characters (`openssl rand -base64 48`). |

Never commit `.env`, and never give a server-only variable the `NEXT_PUBLIC_` prefix.

## Scripts

| Command | What it does |
| --- | --- |
| `pnpm dev` | Development server |
| `pnpm build` / `pnpm start` | Production build and server |
| `pnpm lint` | ESLint (Next.js core-web-vitals and TypeScript rules) |
| `pnpm typecheck` | TypeScript, strict |
| `pnpm test` | Unit tests (no Supabase needed) |
| `pnpm e2e` | End-to-end and visual tests (see [Tests](#tests)) |
| `pnpm e2e:report` | Open the last E2E report |
| `pnpm e2e:baseline` | Re-capture the screenshot baselines after an intended UI change |
| `pnpm test:db` | pgTAP database tests (local Supabase) |

## How it works

### Auth
- Supabase cookie sessions via `@supabase/ssr`. `src/proxy.ts` refreshes the
  session on every request, sends logged-out visitors from `/f/*`, `/r/*`,
  `/recording` and `/settings` to the landing page, and sets a per-request nonce
  Content-Security-Policy.
- The server identifies the user from verified JWT claims (`getClaims()`), never
  from data the browser sends.
- Sign-in with email and password or Google. Email confirmation and OAuth land on
  `/auth/confirm` and `/auth/callback`.

### Data
- **Reads** run on the server (`src/server/queries.ts`): the `(app)` layout loads
  folders and recordings once per page load, and `/r/[id]` loads the transcript
  and AI conversation. An unknown recording, or someone else's, shows the 404 page.
- **Writes** go through Server Actions (`src/server/actions/`). Each one checks
  the session, validates its input with zod (`src/lib/validation.ts`) and queries
  as the user, so RLS applies.
- **Recording:** every 5 seconds, and when the page is hidden, new text is saved
  to IndexedDB and uploaded (`appendChunks`). Stop & Save calls
  `finalizeRecording`, which stores whatever is left (including words the
  recognizer delivers while stopping) and marks the recording ready in one
  transaction (`finalize_recording` RPC). The local copy is cleared only after
  that succeeds. Closing, reloading or going Back asks first.
- **Problems are shown:** a failed save, a browser that can't keep a local copy,
  and speech recognition errors (blocked microphone, no network, ...) appear on
  the recording screen with what to do.
- **Staying awake:** a screen wake lock keeps the computer from sleeping while
  the recording tab is visible. If it sleeps anyway, recognition restarts and the
  missing stretch is shown.
- **Recovery:** on the next load, leftover text is uploaded, and the dashboard
  offers to resume or finish any recording that wasn't saved. One that is still
  live in another tab or on another device is left alone.

### AI assistant
- The browser sends `POST /api/ai/chat` with only `{ recordingId, message }`.
  The route checks the origin, the session and the input, reads the transcript
  and history under RLS, runs the profanity filter in the database, calls the
  worker, and saves the conversation.
- Only the server holds the worker's secret. The worker has no CORS, so browsers
  can't call it.

### Security headers
Strict-Transport-Security, X-Frame-Options `DENY`, `nosniff`, a strict
Referrer-Policy and a Permissions-Policy that allows only the microphone
(`next.config.ts`), plus the nonce-based CSP from `src/proxy.ts`.

## Supabase

- The schema lives in `supabase/migrations/`. `supabase/schema.sql` is a read-only
  snapshot of the end result, for reference.
- Apply migrations: `supabase link --project-ref <ref>`, then `supabase db push`.
- In **Authentication → URL Configuration**, allow `<origin>/auth/callback` and
  `<origin>/auth/confirm` for every origin you use (local, preview, production).
- Use `supabase/templates/confirmation.html` as the "Confirm signup" email template.
- To use the CAPTCHA, set `NEXT_PUBLIC_TURNSTILE_SITE_KEY` **and** turn on Turnstile
  in **Auth → Bot and Abuse Protection** with the matching secret key.

### Inappropriate-word filter
The word list is the table `private.inappropriate_words`. It isn't exposed through
the API, so the browser never sees it; the filter runs in the database
(`filter_inappropriate_words`). Add words in the Table Editor (schema `private`)
or with SQL:

```sql
insert into private.inappropriate_words (word) values ('word1'), ('word2') on conflict do nothing;
```

## AI worker (Cloudflare)

Source: `workers/ai/index.js`, configured by `workers/ai/wrangler.toml`.

- Accepts only `POST` with `Authorization: Bearer <CRAB_AI_WORKER_SECRET>` and
  an `X-Crab-User-Id` header. It caps the body, message, history and transcript
  sizes, and calls `@cf/google/gemma-4-26b-a4b-it`.
- Bindings: `WORKER_AI_BIND` (Workers AI) and `AI_RATE_LIMITER` (Rate Limiting,
  20 requests per 60 s per user). Without the rate limiter, the worker logs a
  warning and doesn't limit.
- Secret: set `CRAB_AI_WORKER_SECRET` on the worker to the same value as the app
  (`npx wrangler secret put CRAB_AI_WORKER_SECRET`, or Settings → Variables and
  Secrets, type *Secret*).
- Deploy: `cd workers/ai && npx wrangler deploy`.

## Tests

```sh
pnpm test       # unit: validation schemas, dashboard transform, AI client, worker
pnpm e2e        # end-to-end and visual (Playwright)
pnpm test:db    # pgTAP RLS tests (local Supabase)
```

The end-to-end suite creates and deletes test users and data, so it runs only
against **local Supabase** or a **dev project** you explicitly allow:

- **Local:** `supabase start && supabase db reset` (needs Docker or OrbStack).
- **Dev project:** create the gitignored `.env.e2e.local` with `E2E_ALLOW_REMOTE=1`,
  `E2E_SUPABASE_URL`, `E2E_SUPABASE_PUBLISHABLE_KEY` and `E2E_SUPABASE_SECRET_KEY`.
  Never point it at production.

Playwright starts its own dev server on port 5179, plus a local stand-in for the
AI worker (`tests/e2e/support/ai-stub.mjs`), so the tests never call Cloudflare.
Reports and traces go to `tests/.output/` (gitignored). Screens are compared at desktop and mobile sizes against `tests/e2e/__baseline__/`;
after an intended UI change, run `pnpm e2e:baseline` and review the new images
before committing.

CI (`.github/workflows/ci.yml`) runs the dependency audit, lint, type-check,
unit tests and a production build on every pull request.
