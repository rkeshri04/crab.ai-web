# Architecture

How Crab.ai is put together: the pieces, who talks to whom, and what happens
from the first request to a saved recording and an AI answer.

## The pieces

```mermaid
flowchart LR
  subgraph Browser
    UI["React UI<br/>(Client Components)"]
    IDB[("IndexedDB<br/>crab_lecture_db")]
    WSA["Web Speech API"]
  end

  subgraph Next["Next.js server (Vercel)"]
    PX["src/proxy.ts<br/>session refresh · route guard · CSP"]
    RSC["Server Components<br/>layouts + pages"]
    SA["Server Actions<br/>src/server/actions"]
    RH["Route Handlers<br/>/api/ai/chat · /auth/*"]
  end

  subgraph Supabase
    AUTH["Auth (JWT, cookies)"]
    PG[("Postgres + RLS")]
  end

  CF["Cloudflare Worker<br/>workers/ai + Workers AI"]

  UI -- "every request" --> PX --> RSC
  UI -- "writes" --> SA
  UI -- "POST /api/ai/chat" --> RH
  UI -- "sign-in / sign-up / refresh RPC" --> AUTH
  UI -- "get_dashboard_data()" --> PG
  WSA --> UI --> IDB
  RSC & SA & RH -- "as the user (RLS)" --> PG
  PX & RSC & SA & RH -- "getClaims()" --> AUTH
  RH -- "Bearer secret" --> CF
```

| Piece | Lives in | Job |
| --- | --- | --- |
| Proxy | `src/proxy.ts`, `src/lib/supabase/proxy.ts`, `src/lib/csp.ts` | Runs before every page and Server Action. Verifies and refreshes the Supabase session, sends logged-out visitors away from protected pages, sets a per-request nonce CSP. |
| Server Components | `src/app/**/layout.tsx`, `page.tsx` | Read data on the server and render the first HTML. |
| Server Actions | `src/server/actions/` | Every write the UI makes (create folder, create recording, append transcript chunks, finalize, claim and heartbeat a recording, delete and restore). |
| Route Handlers | `src/app/api/ai/chat/route.ts`, `src/app/auth/*/route.ts` | The AI chat endpoint and the auth landing routes. |
| Server-only helpers | `src/server/auth.ts`, `queries.ts`, `ai.ts` | Current user, reads, and the AI worker client. All import `server-only`. |
| Client state | `src/components/auth/AuthProvider.tsx`, `src/components/data/UserDataProvider.tsx` | Hold the user and the user's folders/recordings for the client tree. |
| Recording engine | `src/lib/recording/` | Web Speech API wrapper, IndexedDB queue, upload, screen wake lock, leave warning and recovery of unsaved recordings. |
| Supabase | `supabase/migrations/` | Auth, tables, RLS policies and the RPCs. |
| AI worker | `workers/ai/` | Holds the model call. Only the Next.js server can call it. |

## Request lifecycle

Every page load and every Server Action goes through the same path.

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant P as proxy.ts
  participant S as Supabase Auth
  participant L as Root layout
  participant G as (app) layout
  participant Pg as Page

  B->>P: GET /r/123 (cookies)
  P->>S: getClaims() — verify JWT, refresh if near expiry
  S-->>P: claims (+ new cookies)
  alt logged out and path is protected
    P-->>B: 307 → /
  else
    P->>P: nonce + CSP header
    P->>L: request (refreshed cookies, CSP with nonce)
    L->>L: getCurrentUser() → AuthProvider initialUser
    L->>G: children
    G->>G: getCurrentUser() (cached) · loadDashboard()
    G->>Pg: children inside UserDataProvider + AppShell
    Pg->>Pg: getRecordingDetail(id)
    Pg-->>B: HTML + RSC payload, Set-Cookie, CSP
  end
```

1. **Proxy** (`src/proxy.ts`). `updateSession()` creates a Supabase server
   client over the request cookies and calls `getClaims()`, which verifies the
   JWT and refreshes the session if it's about to expire. The proxy is the only
   place allowed to refresh: two refreshers could burn the single-use refresh
   token. New cookies are written both to the request (so this render sees
   them) and to the response, together with no-cache headers.
2. **Route guard.** `/f/*`, `/r/*`, `/recording`, `/trash` and `/settings` redirect to `/` when
   there's no user. This is a first gate only; everything below checks again.
3. **CSP.** A fresh nonce per request; `buildCsp()` allows `'self'`, the nonce
   with `'strict-dynamic'`, Supabase (HTTP + websocket) and Cloudflare
   Turnstile. Static headers (HSTS, `X-Frame-Options`, `Permissions-Policy`
   allowing only the microphone) come from `next.config.ts`.
4. **Root layout** (`src/app/layout.tsx`). Loads the DM Sans font through
   `next/font` (self-hosted), reads the user with `getCurrentUser()` and wraps
   everything in `AuthProvider`. Every page renders per request because the
   nonce and the session are per request.
5. **`(app)` layout** (`src/app/(app)/layout.tsx`). Logged out → renders the
   landing page in place (that's how `/` shows the landing page). Signed in →
   calls `loadDashboard()` and mounts `UserDataProvider` (keyed by user id) and
   `AppShell`. This layout stays mounted across client navigations, so the
   dashboard data is read once per full page load.
6. **Page.** Reads whatever else it needs on the server.

`getCurrentUser()` (`src/server/auth.ts`) is wrapped in React `cache()`, so
the layouts, page and helpers share one verification per request. It never
uses `getSession()`, which trusts the cookie without verifying it.

## Component tree

```
<html>                                   app/layout.tsx           (server)
└─ AuthProvider                          user, signIn*/signOut    (client)
   ├─ LandingPage                        when logged out at "/"
   └─ UserDataProvider                   folders, recordings      (client, seeded by server)
      └─ RecoveryProvider                unsaved recordings       (client)
         └─ AppShell                     sidebar + routing glue   (client)
            └─ FolderActionsProvider     rename/move/delete dialogs (client)
               ├─ Sidebar                a menu below 768 px
               └─ page
                  ├─ /          DashboardScreen → Dashboard, UnfinishedRecordings, NewRecordingModal
                  ├─ /f/[id]    the same DashboardScreen, inside a folder
                  │             (loading.tsx shows it from cached data, actions held back)
                  ├─ /r/[id]    RecordingDetailScreen → RecordingDetailView, RecordingBreadcrumbs
                  │             (loading.tsx shows the same view from cached list data)
                  ├─ /trash     TrashScreen → TrashList, DeleteForeverDialog
                  └─ /settings  placeholder

On /recording, AppShell renders only the page (RecordingSession, full screen):
no sidebar and no FolderActionsProvider.
```

- **`AuthProvider`** exposes `useAuth()`: the server-provided user plus
  `signInWithEmail`, `signUpWithEmail`, `signInWithGoogle`, `signOut`. It
  listens to `onAuthStateChange` only to notice changes (including a sign-out
  in another tab) and then calls `router.refresh()`, so the server decides who
  the user is.
- **`UserDataProvider`** exposes `useUserData()`: profile, folders,
  recordings (formatted by `toRecordingItem`), the folders as a tree
  (`folderTree`), and `refreshDashboard()`, which re-reads everything with one
  `get_dashboard_data()` RPC from the browser.
- **`RecoveryProvider`** exposes `useRecovery()`: the unfinished recordings
  `resume` / `finish`, and `recheck` (see [Recovery](#recovery)).
- **`FolderActionsProvider`** exposes `useFolderActions()`: `openAction()`, which
  every three-dots menu calls (see [Folders](#folders)).
- **`AppShell`** maps the URL to the sidebar's active item, highlights the
  clicked item optimistically (`useOptimistic`) and prefetches `/`, `/trash`
  and `/settings`.
- **Scrolling.** `AppLayout` is exactly as tall as the screen, so the sidebar
  and the phone's top bar never move; a long page scrolls inside `<main>`. The
  dashboard, folders and Trash use `PageFrame`: their header stays put and only
  what is under it scrolls (on screens under 32rem tall, both scroll).
- Below 768 px every `DialogContent` (`components/ui/dialog.tsx`) is a sheet on
  the bottom edge; from there up it's a centered box.
- Screen components in `src/app/(app)` (`DashboardScreen`,
  `RecordingDetailScreen`, `TrashScreen`) wire the router, Server Actions and fetch calls to
  the presentational components in `src/components`.

### Folders

Folders nest up to 10 levels. Each row stores only its parent, and
`buildFolderTree()` (`src/lib/folder-tree.ts`) turns the flat list into a tree in
memory, so browsing needs no further queries. The database enforces the rules of
the tree.

- **The URL is the open folder.** `/` shows the top-level folders and every
  recording; `/f/[id]` shows breadcrumbs, the folder's subfolders and the
  recordings directly in it. Card counts include subfolders. The page only
  checks that the folder is the caller's (`notFound()` otherwise). If the cached
  data doesn't have it, `MissingFolder` reads the data again.
- **Sidebar.** `SidebarFolders` draws the tree with each folder's recordings, and
  those in no folder below it. Top-level folders start expanded; opening a folder
  or recording expands the folders leading to it.
- **Creating.** A new folder goes into the open one. A new recording needs a
  folder, chosen with `FolderPicker` in `NewRecordingModal`: the open one is
  preset, and at `/` it starts empty.
- **Finding the way back.** `/r/[id]` shows breadcrumbs to the recording's
  folder, and cards at `/` show each folder path. Both come from the list already
  held, as does the folder Stop & Save returns to.
- **Renaming, moving, deleting.** `ItemMenu`, the three dots, is on sidebar rows,
  cards and the folder page header: folders offer Rename, Move to… and Delete,
  recordings Move to… and Delete. It sits beside whatever opens the item, never
  inside it. With a mouse the sidebar's dots show on hover or keyboard focus; on
  touch screens always.
- **The dialogs** belong to `FolderActionsProvider`, above the sidebar and the
  page, so they stay open when the phone menu closes. Each calls its Server
  Action, brings the data up to date, and shows a refusal inside the dialog.
  `MoveDialog` greys out the destinations `blockedDestinations()` names (the
  folder, what is in it, and anywhere too deep); the database stays the real
  guard. `DeleteFolderDialog` says how many subfolders and recordings go with the
  folder.
- **Deleting** moves the item to [Trash](#trash). If that takes the open page with
  it (the item, or a folder or recording inside it), the page is replaced with the
  folder the item was in (`routeAfterTrashing()`), and the data is read once
  there. A deletion is followed by `router.refresh()`, so the Trash list and the
  pages Back returns to are read again, and by a recovery check.
- **The Trash page.** `/trash` lists the entries the server read, newest first,
  with where each was, what went with it and the days left. Restore says where the
  item landed (and its new name, if its old one was taken). Delete forever and
  Empty Trash ask first, then also clear this browser's copy of the recordings
  that were deleted. After a change the page reads the list again
  (`router.refresh()`).

Dates and the greeting depend on the viewer's clock, so they're rendered only
after hydration (`useIsClient`); the server renders empty strings in their
place.

## Auth lifecycle

| Flow | Path |
| --- | --- |
| Email sign-in | `LandingPage` → `useAuth().signInWithEmail` → zod check → Turnstile token (if enabled) → `supabase.auth.signInWithPassword` in the browser → cookies set → `router.refresh()` → server re-renders signed in. |
| Email sign-up | Same, with `signUp` and `emailRedirectTo: /auth/confirm`. The email (template `supabase/templates/confirmation.html`) links to `/auth/confirm?token_hash=…`, which calls `verifyOtp` and redirects into the app. A PKCE `code` link is handled too. |
| Google | `signInWithOAuth` → Google → `/auth/callback?code=…` → `exchangeCodeForSession` → redirect to `next`. |
| Sign-out | `supabase.auth.signOut()` → `router.replace("/")` + `refresh()`. |
| Session upkeep | The proxy refreshes on every request. Server Components can't set cookies, and don't need to. |

Sign-in runs in the browser on purpose: Supabase rate-limits auth per client
IP, and from the server every user would share one IP. The `next` parameter on
both auth routes goes through `safeNextPath()` so they can't be used as open
redirects. A database trigger (`handle_new_user_profile`) creates the user's
`profiles` row on sign-up.

## Data lifecycle

### Reads

| What | Where | How |
| --- | --- | --- |
| Folders + recordings list | `(app)` layout → `loadDashboard()` | `get_dashboard_data()` RPC, parsed with zod (`dashboardDataSchema`). |
| One folder | `/f/[id]` → `findFolderId()` | Only whether it exists, is the caller's and isn't in Trash; its contents come from the list above. |
| Same list, after a change | `UserDataProvider.refreshDashboard()` | Same RPC from the browser client. |
| One recording | `/r/[id]` → `getRecordingDetail()` | Recording row, all its `chunks` in order (joined into the transcript) and its `ai_conversations` row, in parallel. Not found, not yours or in Trash → `notFound()`. |
| Trash entries | `/trash` → `loadTrash()` | `get_trash()` RPC, parsed with zod (`trashSchema`). The only read that returns items in Trash, apart from recovery. |

### Writes

Every write is a Server Action. Each one, in order: `getCurrentUser()` →
validate with a zod schema from `src/lib/validation.ts` → query as the user →
return an `ActionResult` (`{ data }` or `{ error }`; failures are returned, not
thrown, so the message survives production builds).

| Action | Does |
| --- | --- |
| `createFolder({ name, parentId })` | Inserts a folder inside `parentId`, or at the top level (`null`). |
| `renameFolder`, `moveFolder` | Change a folder. |
| `moveRecording({ recordingId, folderId })` | Files a recording elsewhere; `null` is Home. |
| `createRecording({ title, language, folderId })` | Checks the folder is the caller's and not in Trash, inserts a recording with status `recording`. |
| `appendChunks({ recordingId, chunks })` | Upserts chunks of a recording that is still `recording`, and leaves it that way. |
| `finalizeRecording({ recordingId, seconds, chunks })` | Calls the `finalize_recording` RPC: upserts the chunks not uploaded yet and sets the recording to `ready` with its duration, in one transaction. |
| `heartbeatRecording({ recordingId })` | From a live recorder every 30 s: touches the row, so `updated_at` is its last activity. |
| `claimRecording({ recordingId, knownActivityAt })` | Takes over an unfinished recording that isn't in Trash, if it has been idle for 2 minutes or the caller wrote its last activity. Returns where to continue. |
| `listRecoverableRecordings({ localIds })` | A read: recordings still in progress, plus the state of those with local data, each saying whether it is in Trash. |
| `trashFolder({ folderId })`, `trashRecording({ recordingId })` | Move an item, with everything in it, to Trash. Refused while a recording is live. |
| `restoreFromTrash({ entryId })` | Brings a Trash entry back; returns the folder it landed in and its name. |
| `deleteForever({ entryId })`, `emptyTrash()` | Delete one Trash entry, or all of them, for good; return the ids of the recordings deleted. |

Renaming and moving treat an item in Trash as gone.

After a write the client calls `refreshDashboard()` to pick up the change
(except `appendChunks` and `heartbeatRecording`, which run during the
recording).

## Recording lifecycle

```mermaid
sequenceDiagram
  autonumber
  participant D as Dashboard
  participant SA as Server Actions
  participant LS as live-session store
  participant R as RecordingSession
  participant RC as recorder
  participant I as IndexedDB
  participant DB as Postgres

  D->>SA: createRecording(title, language, folderId)
  SA->>DB: insert recordings (status = recording)
  SA-->>D: { id }
  D->>LS: startLiveSession({ recordingId, title, language })
  D->>R: router.push("/recording")
  R->>RC: startRecorder (Web Speech API, continuous)
  loop every 5 s, and when the page is hidden
    RC->>I: new final text as a chunk (pending)
    RC->>SA: appendChunks(pending)
    SA->>DB: upsert chunks (status stays recording)
    RC->>I: mark synced
  end
  R->>RC: Stop & Save → save()
  RC->>I: save the last text, upload, read what is still pending
  RC->>SA: finalizeRecording(pending)
  SA->>DB: finalize_recording() — chunks + status ready
  RC->>I: delete local data (only after success)
  R->>D: endLiveSession → "/f/[id]" (the recording's folder) → refreshDashboard()
```

- **Handing over the session.** `src/lib/live-session.ts` is a tiny in-memory
  store (`useSyncExternalStore`). Reloading `/recording` loses it, and the page
  sends the user back to `/`, where the recording can be resumed.
- **Recorder.** `src/lib/recording/recorder.ts` ties the pieces below together;
  the screen only calls it.
- **Transcription.** `handleLiveTranscribe.ts` wraps the browser's
  `SpeechRecognition` and replaces it when the browser ends it. Every 5 s it
  turns new final text into a chunk with the times it was spoken
  (`transcriptBuffer.ts`).
- **Last words.** Stop & Save, leaving and changing language stop the recognizer
  and wait up to 3 s for its final result before saving. Words it never
  finalizes are kept as they were heard, also when it ends or fails on its own.
- **Speech problems.** A blocked or missing microphone, no network, an
  unsupported language or browser: the screen stops saying it's recording and
  explains what to do. Failures are retried after 1 s, doubling up to 30 s, and
  as soon as the browser is back online. A blocked microphone or unsupported
  language waits for the user.
- **Local queue.** `indexedDb.ts` stores chunks in the `crab_lecture_db`
  database under `(recordingId, chunkIndex)`. The index is fixed when the chunk
  is written, and is the same key the database uses.
- **When local storage fails.** The recorder writes through
  `recordingStore.ts`, which also holds unsent chunks in memory. If IndexedDB
  can't be written or read, they're still uploaded and saved, and the screen
  warns that this device has no copy.
- **Upload.** `chunkSync.ts` sends pending chunks in batches, one run at a
  time. A failed upload stays pending and is retried on the next flush. Retries
  are safe because chunks are upserted by index.
- **Saving.** The recording's length is fixed when it stops. If
  `finalizeRecording` fails, the screen says why, the text is kept and **Retry
  save** tries again. Once saved, the app returns to the recording's folder, or
  to `/` if the list doesn't have it. Leaving without saving goes to `/`.
- **Leaving.** `useLeaveGuard.ts` makes the browser prompt before the tab is
  closed or reloaded, and asks before the Back button leaves the screen. A
  recording left that way stays in `recording` until it is recovered.
- **Staying awake.** While recording, `screenWakeLock.ts` holds a
  [Screen Wake Lock](https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API).
  Browsers drop it when the page is hidden, so it's requested again when the page
  is shown. Stop & Save and leaving the screen release it. If it's unsupported or
  refused, recording carries on and the screen says so. No page can keep the lock
  while hidden, or prevent sleep from a closed lid, the Sleep command or a flat
  battery.
- **After sleep.** `sleepWatch.ts` notices a timer firing far too late (over
  15 s for a visible page, 75 s for a hidden one, whose timers browsers slow
  down). The recorder then replaces the recognizer, keeping words it hadn't
  finalized, and the screen shows what's missing. The timer and chunk times
  follow the clock, so they include the gap.
- **Reading it back.** Chunks are read page by page (`src/server/chunks.ts`) and
  grouped into paragraphs of about 30 s (`src/lib/transcript.ts`).

### Recovery

`RecoveryProvider` checks on page load, on returning to the dashboard, on
reconnecting and after a deletion (never during a live session). The logic is in
`src/lib/recording/recovery.ts`.

1. Chunks still pending in IndexedDB are uploaded, also for recordings in Trash.
   If their recording was saved from somewhere else meanwhile, they're added to
   it with `finalizeRecording`. Local data of recordings the server doesn't list
   for this user is left alone.
2. The dashboard lists recordings still in `recording` and not in Trash, with
   **Resume** and **Finish & save**. Nothing is finished automatically.
3. Either action takes the recording over first: upload leftovers, then
   `claimRecording`.

A live recording is protected in two ways:

- **Same browser:** the recorder holds a Web Lock on the recording
  (`recordingLock.ts`). The browser releases it if the tab dies.
- **Other devices:** the recorder's heartbeat keeps `updated_at` recent, and a
  recording active in the last 2 minutes can only be claimed by the browser that
  wrote that time (`activity.ts` remembers it), so a reload doesn't have to wait.

A resumed session continues the earlier timer and transcript. Its chunk indexes
start 1,000 after the last one on the server, so text still queued on another
device slots in before it instead of being overwritten. A device that was offline
for over 2 minutes looks idle; if the recording is finished elsewhere, that
device's remaining text is added the next time it loads the app.

## AI assistant lifecycle

```mermaid
sequenceDiagram
  autonumber
  participant UI as RecordingDetailScreen
  participant RH as /api/ai/chat
  participant DB as Postgres (RLS)
  participant W as AI worker
  participant M as Workers AI

  UI->>RH: POST { recordingId, message }
  RH->>RH: same-origin · JSON · getCurrentUser · size · zod
  RH->>DB: getRecordingDetail (transcript + history)
  RH->>DB: filter_inappropriate_words(transcript)
  RH->>W: POST, Bearer secret, X-Crab-User-Id
  W->>W: check secret · rate limit per user · validate
  W->>M: gemma model (system prompt + transcript + history)
  M-->>W: text
  W-->>RH: { response }
  RH->>DB: upsert ai_conversations (history + reply)
  RH-->>UI: answer streamed as text, or { error }
```

- The browser sends only the recording id and the new message. The server
  reads the transcript and the stored history itself, so the client can't
  inject a fake transcript or history.
- The question appears in the chat immediately; the reply (or an error line)
  streams in token by token. Streaming keeps the connection alive, so long
  answers don't hit a request timeout: the server gives the worker 120 s to
  start answering, the client gives up only after 150 s with no new text, and
  the route may run up to 300 s. If something fails after the text has started,
  the stream ends with a marker and a message for the red error line.
- **Cached transcript and summary.** Saving a recording stores its
  profanity-filtered transcript in `recording_ai` (inside `finalize_recording`),
  so a chat message reads one row instead of every chunk plus a filter pass.
  Users can only read that table, so they can't write unfiltered text into it.
  The Summarize button sends `action: "summarize"`: the route returns the stored
  summary with no model call, or generates it once and stores it. A background
  job (`after()` in `finalizeRecording`) makes the first summary right after
  saving. Saving the recording again clears it. A recording in Trash gets no
  summary, and the route answers "not found" for it.
- **Prompt caching.** The worker sends the recording id as `x-session-affinity`
  and keeps the transcript first in an unchanging system prompt, so follow-up
  questions reuse the model's cached prompt prefix. History is the last 10
  turns (the new message is sent once, not twice). Set `AI_GATEWAY_ID` on the
  worker to route model calls through a Cloudflare AI Gateway for analytics.
- If the filtered transcript is empty, the route answers with a fixed
  "content removed" message without calling the worker.
- `src/server/ai.ts` trims what it sends (up to 600,000 transcript characters, about
  150k of the model's 256k tokens, and the last 20 turns; the model is told if
  the transcript was cut) and maps worker failures to clear messages: timeout → 504, 429 → "too
  many requests", other failures → 502.
- The worker (`workers/ai/index.js`) accepts only `POST` with the shared
  secret (compared in constant time), checks the user id format, rate-limits
  per user with the `AI_RATE_LIMITER` binding (20 per minute), caps body and
  field sizes, and calls the model through the `WORKER_AI_BIND` binding. It has
  no CORS headers, so browsers can't use it.

## Database

All tables live in `public` with Row Level Security on; every policy compares
`user_id` (directly or through the parent recording) with `auth.uid()`.

```
auth.users ─┬─< folders ──────< recordings ─┬─< chunks
            │   (parent_id)    (folder_id)  └── ai_conversations (1 per recording)
            └── profiles (created by trigger on sign-up)

private.inappropriate_words   (no API access)
```

| Object | Purpose |
| --- | --- |
| `folders`, `recordings`, `chunks`, `ai_conversations`, `profiles` | App data. CHECK constraints mirror the zod limits (name ≤ 100, title ≤ 200, language in the 5 supported codes, duration ≤ 24 h, chunk ≤ 200,000 chars). |
| `get_dashboard_data()` | `SECURITY INVOKER`. Returns the caller's folders and recordings that aren't in Trash (with a transcript preview) as one JSON object. |
| `delete_folder(id)` | `SECURITY INVOKER`. Deletes a folder and its subfolders after moving their recordings to its parent. The app no longer calls it; to be dropped once this version is deployed. |
| `check_folder_parent` (trigger) | No cycles, at most 10 levels, parent of the same user and not in Trash. A unique index keeps the names of siblings outside Trash apart. |
| `check_recording_folder` (trigger) | No recording is created in or moved into a folder in Trash. |
| `trash_folder(id)`, `trash_recording(id)` | `SECURITY DEFINER`. Move an item, with everything in it, to Trash. Raise `CF003` while a recording is live. |
| `restore_from_trash(id)`, `delete_forever(id)`, `empty_trash()` | `SECURITY DEFINER`. Bring an entry back, or delete one or all for good. The two that delete return the ids of the recordings deleted. |
| `get_trash()` | `SECURITY INVOKER`. The caller's Trash entries, newest first, as JSON. |
| `private.purge_trash()` | Deletes entries older than 30 days. Run daily by the `purge-trash` job (`pg_cron`); no API role can call it. |
| `finalize_recording(id, duration, chunks)` | `SECURITY INVOKER`. Locks the recording, upserts chunks, marks it ready. Raises `P0002` if the recording isn't the caller's. |
| `filter_inappropriate_words(text)` | `SECURITY DEFINER` so it can read the private word list, which the API never exposes. |
| `private.is_own_folder(id)` | Helper the folder policies use to check that a parent folder is the caller's. |

### Trash

Deleted folders and recordings can be restored for 30 days (see the
[plan](plans/nested-folders-implementation.md#phases-68-deleting-recordings-and-trash)).
Reads skip rows in Trash, while transcript uploads and saving still accept them,
so a device that was offline loses nothing.
Deleting marks rows instead of removing them: `deleted_at` is when, and
`deleted_with` is the id of the item the user deleted. That item is the Trash
entry, and everything marked with its id is restored or removed with it. Users
have no column privilege on either, so only the functions above write them. A
new column on `folders` or `recordings` needs its own `insert` / `update` grant.

The app only ever uses the **publishable** key. `src/lib/env.ts` refuses to
start with a secret or `service_role` key, so every query is bound by RLS.
Migrations in `supabase/migrations/` are the source of truth;
`supabase/schema.sql` is a readable snapshot. Generated types are in
`src/lib/supabase/database.types.ts`.

## Security layers

A request has to pass each of these independently:

1. **Proxy:** session verified, protected routes gated, nonce CSP.
2. **Server code:** every layout, page, action and route calls
   `getCurrentUser()` itself and validates input with zod.
3. **Postgres:** RLS on every table, `SECURITY INVOKER` RPCs, constraints
   matching the app's limits.
4. **AI path:** same-origin and content-type checks, a server-only worker
   secret, per-user rate limiting, size caps at both ends.
5. **Headers:** HSTS, `X-Frame-Options: DENY`, `nosniff`, strict referrer,
   microphone-only `Permissions-Policy`.
6. **Bots:** optional Cloudflare Turnstile on sign-in and sign-up, verified by
   Supabase Auth.

## Configuration

| Variable | Read by | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | `src/lib/env.ts` (validated at import) | Browser and server. |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | `src/lib/env.ts` | Optional. |
| `CRAB_AI_WORKER_URL`, `CRAB_AI_WORKER_SECRET` | `src/server/ai.ts` (validated per call) | Server only. A missing value makes AI requests fail with 503; the build still succeeds. |

The worker reads `CRAB_AI_WORKER_SECRET` from its own secrets and its
bindings from `workers/ai/wrangler.toml`.

## Source map

```
src/
  proxy.ts                     request entry: session, guard, CSP
  app/
    layout.tsx                 font, getCurrentUser, AuthProvider
    (app)/layout.tsx           landing vs. app, loadDashboard, providers
    (app)/page.tsx             /            → DashboardScreen
    (app)/f/[id]/              /f/[id]      → page (ownership check), loading → DashboardScreen
    (app)/r/[id]/              /r/[id]      → page (server read), loading, RecordingDetailScreen
    (app)/recording/page.tsx   /recording   → RecordingSession
    (app)/trash/               /trash       → page (server read), loading, TrashScreen
    (app)/settings/page.tsx    /settings
    api/ai/chat/route.ts       AI endpoint
    auth/callback, auth/confirm  OAuth and email-link landing
    design-system/             dev-only component gallery (404 in production)
    not-found.tsx, globals.css
  assets/icons/                two logo sets, each with logo.svg (in the app) and favicon.svg (browser tab)
    mic-center-logo/           unused right now.
    crab-logo/                 logo.svg in use; also mascot.svg (large illustration) and favicon-with-mic.svg
  components/                  UI by feature; ui/ holds the base components
  context/                     useUserData(), useRecovery() and useFolderActions() contracts
  hooks/useAuth.tsx            useAuth() contract
  lib/
    supabase/                  browser, server and proxy clients; DB types
    recording/                 recorder: speech recognition, IndexedDB queue, upload, recovery
    validation.ts              zod schemas shared by client, actions and route
    folder-tree.ts             the folder tree built from the flat list
    trash.ts                   Trash RPC schemas, days left, what the app says, where a deletion leads
    use-submit.ts              busy and error state of a dialog's submit button
    routes.ts                  folder and recording URLs
    dashboard.ts               RPC schema and display formatting
    transcript.ts, env.ts, csp.ts, safe-redirect.ts, live-session.ts, use-is-client.ts, utils.ts
  server/
    auth.ts                    getCurrentUser()
    queries.ts                 loadDashboard(), loadTrash(), findFolderId(), getRecordingDetail(), getAiContext()
    chunks.ts                  loadChunks()
    ai.ts                      askWorker()
    summary.ts                 cached recording summaries
    actions/                   folders, recordings (create, append, finalize), recovery, trash;
                               shared: authorize, folder-errors, result
```
