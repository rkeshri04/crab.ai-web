# Architecture

How Crab.ai is put together: the pieces, how a request travels, and what happens
from a new recording to an AI answer and the Planner. For setup, see the [README](../README.md).

## The pieces

```mermaid
flowchart LR
  subgraph Browser
    UI["React UI"]
    IDB[("IndexedDB")]
    WSA["Web Speech API"]
  end

  subgraph Next["Next.js server (Vercel)"]
    PX["Proxy<br/>session · route guard · CSP"]
    RSC["Server Components"]
    SA["Server Actions"]
    RH["Route Handlers<br/>AI chat · auth"]
  end

  subgraph Supabase
    AUTH["Auth"]
    PG[("Postgres + RLS")]
  end

  CF["Cloudflare Worker<br/>+ Workers AI"]

  UI -- "page requests" --> PX --> RSC
  UI -- "writes" --> SA
  UI -- "AI questions" --> RH
  UI -- "sign-in" --> AUTH
  UI -- "refresh the dashboard" --> PG
  WSA --> UI --> IDB
  RSC & SA & RH -- "as the user" --> PG
  RH -- "shared secret" --> CF
```

| Piece | Lives in | Job |
| --- | --- | --- |
| Proxy | `src/proxy.ts` | Verifies and refreshes the session, guards signed-in pages, sets the Content-Security-Policy. |
| Pages | `src/app/` | Server Components read data and render. |
| Server Actions | `src/server/actions/` | Changes to folders, recordings, chats and the Planner. |
| UI | `src/components/` | The interface. |
| Recording engine | `src/lib/recording/` | Speech recognition (the browser's, or the iOS app's while the phone is locked), local queues, upload and recovery. |
| Database | `supabase/` | Auth, tables, Row Level Security and SQL functions. |
| AI worker | `workers/ai/` | Calls the model. Only the Next.js server can call it. |

## Request lifecycle

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant P as Proxy
  participant S as Supabase Auth
  participant A as App

  B->>P: request a page (cookies)
  P->>S: verify the session, refresh if near expiry
  S-->>P: user (+ new cookies)
  alt logged out and the page is protected
    P-->>B: redirect to /
  else
    P->>A: request with a per-request CSP nonce
    A->>A: check the user again, read data under RLS
    A-->>B: rendered page
  end
```

The proxy is only the first gate: pages, actions and routes each check the user
again, and the database enforces access on its own. Sign-in (email and password,
or Google) runs in the browser, so Supabase can rate-limit each visitor
separately. So do changing a password, which asks for the current one, and
resetting a forgotten one by an emailed link.

## Recording lifecycle

```mermaid
sequenceDiagram
  autonumber
  participant U as App
  participant R as Recorder
  participant I as IndexedDB
  participant SA as Server Actions
  participant DB as Postgres

  U->>SA: create a recording
  SA->>DB: insert (status: recording)
  U->>R: open the live session
  loop every 5 seconds, and when the page is hidden
    R->>I: save new text locally
    R->>SA: upload what is pending
    SA->>DB: store the chunks
  end
  U->>R: Stop & Save
  R->>SA: finalize with anything left
  SA->>DB: store it and mark ready, in one transaction
  R->>I: delete the local copy (only after success)
```

- Text is kept on the device until the server has it. A failed upload is retried.
- Microphone, network and browser problems are shown on the recording screen.
- The screen is kept awake while the recording tab is visible. If the computer
  sleeps anyway, recognition restarts and the missing stretch is shown.
- Closing, reloading or going Back asks first.

### Recovery

On the next load, leftover text is uploaded, and the dashboard offers to resume
or finish any recording that wasn't saved. Nothing is finished automatically, and
a recording still live in another tab or on another device is left alone.

## AI assistant lifecycle

```mermaid
sequenceDiagram
  autonumber
  participant UI as Browser
  participant RH as AI chat route
  participant DB as Postgres (RLS)
  participant W as AI worker
  participant M as Workers AI

  UI->>RH: recording id + question
  RH->>RH: check origin, user and input
  RH->>DB: read the filtered transcript and history
  RH->>W: forward, with the shared secret
  W->>W: check the secret, rate limit and input
  W->>M: transcript, history, question
  M-->>W: answer
  W-->>RH: answer stream
  RH-->>UI: answer stream
  RH->>DB: save the conversation
```

The browser never sends the transcript or history, so they can't be faked.
Inappropriate words are removed in the database before the model sees the text.
Summaries are generated once per saved recording and then reused.

The chat across all recordings works the same way, with its own route: the
browser saves a question, then sends only the chat's id and the local date. The
server claims the question, picks as much lecture text as fits a budget (from
everything, or only the folders and recordings mentioned with `@`), adds the
upcoming Planner items of the same scope and streams the answer. When the
lectures don't all fit, the lectures a question is about are sent whole, found
by comparing the question with a search index written when a recording is saved
(numeric embeddings of pieces of its transcript, kept in the database with
pgvector); without an index, or when it
can't be used, the newest lectures are sent. Mentions always mean exactly the
lectures chosen. Answers
are shown without images or raw HTML, and the app builds the links to the
lectures they cite. An answer can offer a new Planner item as a card; it is
saved only when the user presses **Add**. Design notes:
[chat plan](plans/global-chat-implementation.md),
[lecture routing plan](plans/lecture-routing-implementation.md).

## Planner lifecycle

```mermaid
sequenceDiagram
  autonumber
  participant SA as Server
  participant DB as Postgres
  participant W as AI worker
  participant UI as Planner page

  SA->>DB: claim the saved recording (counted)
  SA->>DB: read the filtered transcript and upcoming items
  SA->>W: a piece of the transcript at a time
  W-->>SA: what was said, as JSON
  SA->>SA: check quotes, work out dates, match existing items
  SA->>DB: store suggestions, hints and proposed date changes
  UI->>DB: confirm, edit or dismiss
```

The scan runs in the background after saving; the page can run it for lectures
not checked yet. Its output is untrusted, since something said in a lecture can
steer the model: it can only suggest items or propose a new date, never confirm,
change or delete one. An entry is kept only if its quote is in the transcript,
and the app, not the model, works out the date.

## Data model

```
users ─┬─< folders ──────< recordings ─┬─< transcript chunks
       │   (nested)                    ├─< marked moments
       │                               ├── AI conversation
       │                               ├── filtered transcript + summary
       │                               └── search index (passage embeddings)
       ├─< chats ─< chat messages
       ├── subscription ─> plan
       ├─< daily usage counts
       ├─< planner items, exam hints, scanned recordings
       └── profile
```

- Every table has Row Level Security: users reach only their own rows.
- Folders nest up to 10 levels.
- Users can't write chat messages, plans, usage counts or search indexes;
  database functions do.
- Users can't write what a Planner item quotes from a lecture; only the scan's
  database functions do. Design notes:
  [planner plan](plans/usage-limits-and-planner-implementation.md).
- Each user is on a plan. The database enforces its limits on new recordings and
  AI requests, and one daily limit on AI requests for all users together.
- Deleted folders and recordings stay in Trash for 30 days and can be restored.
  A daily database job removes older ones. Design notes:
  [nested folders plan](plans/nested-folders-implementation.md#phases-68-deleting-recordings-and-trash).
- Deleting an account removes it and all its data at once, without Trash. A
  database function does it, and can only delete its caller.

## Security layers

1. **Proxy:** session verified, protected pages gated, nonce-based CSP.
2. **Server code:** every page, action and route checks the user and validates
   input.
3. **Database:** Row Level Security and constraints matching the app's limits.
   The app only ever uses the publishable key.
4. **AI path:** same-origin check, a server-only worker secret, per-user rate
   limiting, the plan's limits and size limits. The
   model has no tools, and its answers are shown as untrusted text.
5. **Headers:** HSTS, no framing, `nosniff`, strict referrer, microphone-only
   permissions.
6. **Bots:** optional Cloudflare Turnstile on sign-in, sign-up and password resets.
