# Plan: Usage limits and Planner

Status: **phase 1 built and its migration pushed**; its affected e2e specs and
new settings screenshots are still to run. **Phase 2 done on made-up
transcripts**: 12 short English and Japanese ones gave 25 of 25 items, no wrong
date and one missing date. The run on real lectures moved to
[phase 9](#phase-9-finish). **Phase 3 built** and its migration pushed.
**Phase 4 built** and the worker deployed. **Phase 5 built** and **phase 6
built**; the app isn't deployed, and screenshots with the sidebar are out of date
until [phase 9](#phase-9-finish). **Phase 7 built** and its code is on the dev
worker. The scan was also run through the deployed dev
worker on 12 harder made-up transcripts and a spoken one: no item invented, no wrong date, 3
missing dates, and one vaguely worded item missed. **Phase 8 built**; its worker
prompt isn't deployed yet, so how well the model offers items is untried.
**Next: phase 9.**

Two goals, in this order:

1. **Usage limits** ([phase 1](#phase-1-usage-limits)): each user is on a plan,
   and the database enforces that plan's limits on what already exists. It ships
   on its own.
2. **Planner** (phases 2 to 9): a **Planner** page that lists the exams, quizzes, assignments and
   class preparation mentioned in a user's lectures, without being asked. Each
   saved recording is scanned once. The user checks, corrects and adds items,
   sees them as a timeline or a calendar, and the chat across recordings knows
   what is there.

## Decisions

### Usage limits

| # | Question | Decision |
| --- | --- | --- |
| L1 | Where limits live | In the database: `plans`, `subscriptions` and `usage`. The plan is **not** a column of `profiles`, which users can update. |
| L2 | Who enforces them | Postgres functions and a trigger. The screens only show them. No Edge Functions and no new secret. |
| L3 | Plans now | Only `free`. A user without a subscription row is on it. Moving someone is editing one row in Supabase. |
| L4 | Saving a lecture | **Never refused.** A recording limit is checked only when a new recording starts. |
| L5 | Deleting | Gives no quota back: uses are counted, not rows. |
| L6 | Failed attempts | Count, as chat answers do today. |
| L7 | The whole app | Also one daily limit on AI requests for all users together, since the free allocation is shared. |
| L8 | Not now | Payments, checkout and upgrade screens. |

### Planner

| # | Question | Decision |
| --- | --- | --- |
| 1 | Name and URL | **Planner**, `/planner`, in the sidebar between Dashboard and Chat. |
| 2 | Item types | **Exam**, **Quiz**, **Assignment** (anything handed in or presented), **Prep** (read or bring something). |
| 3 | Not collected | Personal to-dos, past events, vague advice ("study more"). |
| 4 | Exam hints | Not items. They belong to a course and show inside its exam. |
| 5 | Trust | Found items are **suggested** until the user confirms, edits or dismisses them. They show in their date's place, marked, so an unreviewed deadline isn't hidden. |
| 6 | The user's values | Never overwritten. A later lecture that moves a date **proposes** the change. |
| 7 | Dismissed | Stays dismissed, also after another scan. |
| 8 | Unclear date | Never guessed. The item goes under **No date** with the lecturer's words. |
| 9 | When scanning happens | Automatically after a recording is saved. Older recordings: a button on the page. |
| 10 | Chat | Reads the Planner. It can suggest an item with an **Add** button, and never writes by itself. |
| 11 | Course | The recording's folder. Filtering by a folder includes its subfolders, as mentions do. |
| 12 | Recording deleted | Confirmed items stay, without the quote and link. Suggested items and hints go with it. In Trash, the same things are hidden. |
| 13 | Language | Titles and hints are in the lecture's language. The page's own text stays English. |

## Design

### Screen

```
Planner                [All courses ▾]  [Timeline | Calendar]  [+ Add]
2 to review · 4 lectures not checked yet [Check now]

Overdue
  Mon 30   Essay draft           Assignment · History      ☐
This week
  Thu 10   Lab report            Assignment · Chemistry    ☐
  Fri 11   Midterm   Suggested   Exam · Biology · 3 hints  [✓] [✕]
Next week
  Mon 14   Read chapter 6        Prep · History            ☐
No date
  "after the break"  Quiz        Biology
Done (5) ▸
```

- **Timeline** is the default. Groups: Overdue, This week, Next week, Later,
  No date, Done (collapsed).
- **Calendar** is a month grid. Below 768 px a day shows dots, and the chosen
  day's items are listed under the grid. Undated items are listed beside it, so
  switching views loses nothing.
- **Details** open in a panel (a bottom sheet on phones): title, type, date,
  time, course, notes, done, the quote, a link to the lecture, hints for an
  exam, and any proposed change with **Accept** and **Keep mine**.
- The view is remembered in this browser. `/planner?item=<id>` opens an item, so
  chat can link to it.
- Same tokens, type and spacing as the rest of the app. No new dependency.

### Storage

| Table | Columns | Users may |
| --- | --- | --- |
| `planner_items` | `id`, `user_id`, `type`, `title` (≤ 200), `due_date`, `due_time`, `date_words`, `notes` (≤ 2,000), `folder_id`, `recording_id`, `quote` (≤ 500), `status` (`suggested`, `confirmed`, `dismissed`), `done_at`, `proposed` jsonb, `created_at`, `updated_at` | read, delete, add, edit their own fields |
| `planner_hints` | `id`, `user_id`, `recording_id`, `text` (≤ 300), `quote` (≤ 500), `created_at` | read, delete |
| `planner_scans` | `recording_id`, `user_id`, `text_hash`, `started_at`, `finished_at` | read |

- All have RLS limited to the owner. A manual item's `folder_id` must be the
  caller's own.
- `due_date` and `due_time` have no time zone: "Friday 5 pm" means the clock
  where the class is.
- `recording_id`, `quote`, `date_words` and `proposed` are written only by
  functions.
- A found item's course is read from its recording's current folder, so moving
  the recording moves the item. `folder_id` is for manual items, and keeps the
  course of a confirmed item whose recording is deleted.
- Nothing new on `folders` or `recordings`, so no new column grants there.

| Function (`SECURITY DEFINER`, `search_path = ''`, `auth.uid()`) | Does |
| --- | --- |
| `claim_planner_scan(recording_id)` | Refuses a recording that is in Trash, not ready, already scanned with the same text, or being scanned (claims expire after 5 minutes). Uses one `planner_scans` of the [usage limits](#phase-1-usage-limits). |
| `finish_planner_scan(recording_id, items, hints, proposals)` | In one transaction: replaces this recording's **untouched** suggestions and its hints, adds the new ones, records proposals, marks the scan done. Null `items` releases the claim after a failure. |
| `resolve_planner_proposal(item_id, accept)` | **Accept** or **Keep mine**: users can't write `proposed`. |

A suggestion is untouched while it has no proposal; a trigger confirms one the
user edits. A trigger on deleting a recording applies decision 12, and keeps
dismissed items, without quote and link, for decision 7.

### One scan

1. `finalizeRecording` already makes the summary in `after()`. The scan runs
   there too, and neither waits for the other.
2. `claim_planner_scan`, then read `clean_transcript` (or filter the chunks, as
   `getAiContext()` does).
3. A long transcript is read in overlapping pieces, sized with the weighting in
   `lib/chat-context.ts`, so Japanese fits the model and the middle is never
   skipped.
4. The worker gets the piece, the lecture's date and weekday, and the upcoming
   items (at most 100, with course), and returns JSON.
5. The app checks the JSON with zod and **drops any entry whose quote isn't in
   the transcript**. That removes most invented items.
6. Dates are worked out by a pure helper, not by the model. The model returns
   what was said (a month and day, a weekday and which week, or "in n days");
   the helper turns it into a date from the lecture's local date. Anything else
   has no date.
7. A found item matching an existing one (same course, type and date, or named
   by the model) isn't added twice. A different date becomes `proposed`.
8. `finish_planner_scan` stores the result.

The lecture's local date needs the user's time zone, so `finalizeRecording` and
the scan action accept an IANA `timeZone`.

A scan that fails or is cut off leaves the recording "not checked yet", and the
page's **Check now** runs it again, one recording at a time. That is also how
older recordings are scanned.

### Worker

`workers/ai` gains a third request shape: `{ scan: { text, lectureDate,
upcoming }, sessionId }`, with its own system prompt, no streaming and a low
output limit. The transcript is delimited and described as material, never
instructions. The two existing shapes stay as they are.

### Chat

**Reading** (phase 7). The context gets a Planner section: upcoming and recently
passed items that are within the question's scope, never dismissed ones, within
10,000 of the existing budget. It goes after the sources, so the cached prefix
survives a change to it. `POST /api/chat` also takes `today`, so "what's due
this week?" works.

**Suggesting** (phase 8). The answer may end with a marked block holding the
proposed item. The app parses it and shows a card: **Add**, or **Already in
Planner** with a link, decided by the same matching helper as the scan. Adding is
the user's click on a Server Action. The block is hidden while streaming, and
one that doesn't parse is ignored.

### Security

| Risk | Answer |
| --- | --- |
| Prompt injection (something said in a lecture) | The scan stores model output without a click, so it can only add **suggestions** and **proposals**. It can't confirm, change or delete anything. |
| Harmful content in a title or quote | Plain text only, never markdown or links. Types and lengths are checked in zod and the database. Links are built by the app from ids. |
| Others' data | Reads and writes run as the user under RLS; functions use `auth.uid()`. |
| Cost abuse | One scan per version of a transcript, a daily limit in the database, the worker's rate limit, size caps at app and worker. |
| Privacy | Saving already sends a transcript for its summary; the scan sends it once more, with upcoming item titles. The privacy page says so, and what stays after deleting. |
| Logs | No transcript, quote or item title in logs. |

### Cost

A one-hour English lecture is roughly 12,000 tokens, so a scan is about 110 of
the account's 10,000 free neurons a day, plus a little output. The summary costs
about the same, so saving a lecture roughly doubles. Prices are in the
[global chat plan](global-chat-implementation.md#cost).

## Phase 1: usage limits

### Storage

One new migration, `supabase/migrations/<timestamp>_usage_limits.sql`.

| Table | Columns | Users may |
| --- | --- | --- |
| `plans` | `id` (`free`), `name`, one column per limit (empty = unlimited) | read |
| `subscriptions` | `user_id`, `plan_id`, `updated_at` | read their own |
| `usage` | `user_id`, `day` (UTC), `metric`, `count` | read their own |
| `private.app_usage` and the app-wide limit | `day`, `count` | nothing |

Nobody writes `plans` or `subscriptions` through the API.

### Limits

| Metric | Counted when | Free, to start |
| --- | --- | --- |
| `chat_answers` | `claim_chat_answer` | 50 a day (as today) |
| `recording_answers` | a question in the chat inside a recording | 50 a day (none today) |
| `summaries` | a summary is generated, in the background or on click. A stored one is free. | 20 a day (none today) |
| `recordings` | a new recording is created | 10 a day, 150 a month (none today) |
| `planner_scans` | a Planner scan (from phase 3) | 30 a day |
| app-wide | any counted AI request, from anyone | 500 a day |

The numbers are starting values and are changed by editing the row. A month is
the UTC calendar month. The app-wide limit counts requests, not their size, so it
caps runaway use but doesn't guarantee the free allocation lasts the day.

### Enforcing

| Object | Does |
| --- | --- |
| `private.consume_quota(metric)` | Adds one use if the plan and, for AI metrics, the app-wide limit allow it, in single statements so parallel requests can't pass together. Raises `QU001` (the user's limit) or `QU002` (the app's). |
| `consume_quota(metric)` | `SECURITY DEFINER`, for the app's routes. Only `recording_answers` and `summaries`. A user who calls it directly only uses up their own quota. |
| `claim_chat_answer` | Replaced: uses `private.consume_quota`. `private.chat_daily_limit()` is dropped. |
| `before insert` trigger on `recordings` | Uses one `recordings`. A trigger, because users can insert rows without the app. |
| `get_my_limits()` | The caller's plan, limits and use today and this month. |

`ai_usage` is replaced by `usage`: the migration copies its counts and drops it.

The worker's secret stays on the server, so no AI request can skip the route that
counts it.

### App

| Area | Change |
| --- | --- |
| `src/app/api/ai/chat/route.ts`, `src/server/summary.ts` | Use quota before calling the worker. A background summary that is refused is skipped quietly. |
| `src/server/actions/recordings.ts`, `chat-errors.ts` | `QU001` and `QU002` as clear messages saying when the limit resets. |
| `/settings` | The plan, and what is used and left. |
| Privacy page | Usage counts are stored. |

**Tests:** a user can't write `plans`, `subscriptions` or `usage`, or read
another's; each limit holds, per day and per month; the app-wide limit holds; a
user's own subscription row changes their limits; deleting gives nothing back;
saving, uploading and recovering are never refused; a refused request never
reaches the AI stub. Also `supabase/schema.sql`, `database.types.ts`,
`rls_isolation.test.sql` (raise `plan()`), and `docs/agents/` (`database.md`,
`ai.md`, `recording.md`, `ui.md`).

**Done when** `pnpm test:db`, `pnpm typecheck && pnpm lint && pnpm test` and the
affected e2e specs pass.

## Phase 2: prove the extraction

A noisy list isn't worth building, so the extraction is tried before the rest.
Phase 1 doesn't depend on it.

- Write the scan prompt and the date and quote helpers.
- Run them with `pnpm eval:planner` on about 10 transcripts, English and
  Japanese, with the expected items written down first.

**Done when** at least 8 of 10 found items are right, at least 8 of 10 real ones
are found, and no date is wrong (a missing date is acceptable). Made-up
transcripts are enough to go on; real lectures are checked in
[phase 9](#phase-9-finish). Transcripts stay out of git.

## Phase 3: Planner database

One new migration, `supabase/migrations/<timestamp>_planner.sql`: the tables,
checks, indexes (`planner_items (user_id, due_date)`), RLS, column grants, the
functions and the trigger. Update `supabase/schema.sql`, `database.types.ts` and
`rls_isolation.test.sql` (raise `plan()`).

**Tests:** another user can't read, change, delete, scan or attach to anything;
users can't write the function-only columns; a second claim and an unchanged
transcript are refused; the daily limit holds; a rescan keeps confirmed, edited
and dismissed items; decision 12 on deleting; deleting a user removes
everything.

**Done when** `pnpm test:db`, `pnpm typecheck` and `pnpm test` pass.

## Phase 4: scanning

| Area | Change |
| --- | --- |
| `src/lib/planner/` | Types, result schema, pieces, quote check, dates, matching. |
| `src/lib/validation.ts` | Item, edit, review and scan schemas; `timeZone`. |
| `src/server/planner-scan.ts`, `ai.ts` | The scan and its worker request. |
| `src/server/actions/recordings.ts` | Starts the scan after saving. |
| `workers/ai/index.js` | The scan request shape. |
| `src/lib/limits.ts` | Words and shows the `planner_scans` limit. |

**Tests:** dates (week and year ends, lecture late at night, unclear words),
invented quote dropped, bad JSON, long Japanese transcript, duplicate and moved
date, worker validation, existing shapes unchanged, a failed scan doesn't fail
saving.

**Done when** `pnpm typecheck && pnpm lint && pnpm test` pass.

## Phase 5: page and timeline

| Area | Change |
| --- | --- |
| Route | `/planner` with `loading.tsx`; in `PROTECTED` (`src/proxy.ts`). |
| `src/server/queries.ts` | `loadPlanner()`. |
| `src/server/actions/planner.ts` | Add, edit, confirm, dismiss, done, delete, accept or refuse a proposal, scan one recording. |
| `src/components/planner/` | Timeline, item row, details panel, item form, course filter. |
| `AppShell`, `Sidebar`, `routes.ts` | The link, active state, prefetch. |

**Tests:** unit tests for grouping and which hints belong to an exam; actions;
`tests/e2e/planner.spec.ts` with the AI stub (saved recording produces
suggestions, review, edit, add, done, proposal, check older recordings, another
user's item); keyboard and 390 px.

**Done when** those and the full verification pass.

## Phase 6: calendar

The month grid and view switch, hand-built. Arrow keys move between days, and
each day announces its date and number of items.

**Tests:** unit tests for the grid (month and year edges); e2e for keyboard,
switching views and 390 px.

## Phase 7: chat reads the Planner

Context section, `today`, worker field and prompt.

**Tests:** scope follows mentions, dismissed and trashed items left out, budget
kept, checked at the AI stub.

## Phase 8: chat suggests items

The marked block, its parser, the card and **Add**.

**Tests:** parser (split across stream pieces, invalid, several), new and
existing items, nothing saved without the click.

## Phase 9: finish

**Real lectures first.** Run `pnpm eval:planner` on real transcripts the user
provides, English and Japanese, including long lectures, with the expected items
written down first. The bar is the same as in
[phase 2](#phase-2-prove-the-extraction). If it fails, stop and decide: change
the prompt, the model or the scope. The Planner isn't rolled out before it
passes.

Visual baselines (timeline, calendar, panel, sidebar), the privacy page,
`docs/agents/` (new `planner.md`, index, `ai.md`, `ui.md`, `database.md`,
`folders-trash.md`), `docs/architecture.md` and the README. Each phase also
updates what it changes.

## Rollout

Each step needs a go-ahead.

Phase 1 first: back up the data, push its migration, then deploy the app. The
migration drops `ai_usage` after copying it.

Then the Planner:

1. Deploy the worker. It still serves the current app.
2. Back up the data, then push the migration.
3. Deploy the app. This plan builds on the chat across recordings, so that app
   deployment comes first or with it.

## To verify

- Scans stay good on rough browser transcripts, long lectures and mixed
  languages.
- An instruction planted in a transcript produces no odd items.
- Summary and scan both finish within the 300 s of `after()` on Vercel.
- On a real phone, the calendar and the sheet are comfortable to use.

## Out of scope

Reminders and notifications, calendar export (a likely next step: it needs no
dependency and brings the phone's reminders), recurring items ("a quiz every
Friday"), syncing with other calendars, times inside the audio, sharing, "next
up" on the dashboard, changing or deleting items from chat, and the `/quiz` and
`/catchup` commands.
