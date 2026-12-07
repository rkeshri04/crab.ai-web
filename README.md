# Crab.ai web

Crab.ai records lectures and meetings in the browser, transcribes them live, and
lets you ask an AI assistant about them. Deadlines mentioned in a lecture are
collected in a planner.

- **Live transcription** with the browser's Web Speech API (English, Spanish,
  French, German, Japanese), queued in IndexedDB and uploaded every few seconds
  while recording.
- **Nested folders and recordings** on a dashboard, with the full transcript of each recording.
  Folders can be renamed and moved, and recordings moved between them. Deleted
  folders and recordings stay in Trash for 30 days, from where they can be
  restored.
- **AI assistant** per recording (summaries, action items, free-form questions),
  with the conversation saved.
- **Chat** across all recordings, or only the folders and recordings chosen
  with `@`: saved conversations in the sidebar, answers that stream in, cite
  their lectures and can be stopped or retried.
- **Planner** with the exams, quizzes, assignments and class preparation
  mentioned in lectures, found after saving and checked by the user. A timeline
  and a calendar by course; the chat knows what is there and can offer new items.
- **Usage limits** per plan on new recordings and AI requests, enforced by the
  database and shown under Settings.

## Stack

| Part | What |
| --- | --- |
| Frontend and server | Next.js 16 (App Router, React 19, Server Actions, Route Handlers), TypeScript, Tailwind CSS, Radix UI |
| Auth and database | Supabase: Postgres with Row Level Security, cookie sessions via `@supabase/ssr` |
| AI | Cloudflare Worker running Workers AI, called only by the Next.js server |
| Tests | Vitest (unit), Playwright (end-to-end and visual), pgTAP (database) |

## Project structure

```
src/
  app/            Routes (App Router), including the two AI routes and auth callbacks
  components/     UI, grouped by feature
  server/         Server-only code: reads, Server Actions (all writes), AI client
  lib/            Shared code: validation, Supabase clients, recording engine
  proxy.ts        Session refresh, route protection, Content-Security-Policy
supabase/         Migrations (source of truth), schema snapshot, email templates
workers/ai/       Cloudflare AI worker
tests/            Unit (Vitest), end-to-end and visual (Playwright), database (pgTAP)
docs/             Architecture overview and implementation plans
```

## How it works

Transcripts are saved on the device and uploaded while recording, so an
interrupted recording can be resumed or finished later. All data is protected by
Row Level Security, and only the server can call the AI worker. See
[docs/architecture.md](docs/architecture.md) for the diagrams and details.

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
| `pnpm eval:planner` | The Planner scan against the real model (see [tests/planner-eval](tests/planner-eval/README.md)) |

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
  an `X-Crab-User-Id` header. It takes a question about one recording or about
  many, or a piece of a transcript to scan for the Planner, caps the size of the
  body and of each field, and calls `@cf/google/gemma-4-26b-a4b-it`.
- Optional variable `AI_GATEWAY_ID` routes calls through a Cloudflare AI
  Gateway. Turn that gateway's logging off: prompts contain transcripts.
- Bindings: `WORKER_AI_BIND` (Workers AI) and `AI_RATE_LIMITER` (Rate Limiting,
  20 requests per 60 s per user). Without the rate limiter, the worker logs a
  warning and doesn't limit.
- Secret: set `CRAB_AI_WORKER_SECRET` on the worker to the same value as the app
  (`npx wrangler secret put CRAB_AI_WORKER_SECRET`, or Settings → Variables and
  Secrets, type *Secret*).
- Deploy: `cd workers/ai && npx wrangler deploy`.

## Tests

```sh
pnpm test       # unit: validation, actions, AI client, worker, Planner helpers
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
