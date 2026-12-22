# Plan: recording page layout

Status: **phase 1 done** (the on-screen keyboard is still to be checked on real
phones); phases 2 and 3 not started. The overall direction (tabs on phones, a floating chat
on wider screens, a setting to go back) is agreed, and so are the decisions
below.

Goal: on `/r/[id]`, give the transcript the room it needs and keep the assistant
one tap away. Today the two compete for space on a computer and are stacked on a
phone, where a long transcript hides the assistant.

Three phases:

1. **Tabs on phones, and each part loading by itself** ([phase 1](#phase-1-phone-tabs-and-independent-loading)).
2. **A floating chat on wider screens** ([phase 2](#phase-2-floating-chat)).
3. **A setting to choose the layout** ([phase 3](#phase-3-the-setting)).

Phase 1 can ship alone. Phases 2 and 3 ship together, so that nobody loses the
side-by-side layout without a way back to it.

## Today

| Piece | Now | Code |
| --- | --- | --- |
| Wide page | Transcript card, with a 350 px assistant beside it. | `RecordingFrame` in `RecordingDetailView.tsx` |
| Narrow page (phones, and tablets beside the sidebar) | The same two cards stacked, each up to about 90% of the screen's height. The page, the transcript and the conversation all scroll separately. | `RecordingFrame`, `TranscriptContent.tsx`, `AIAssistant.tsx` |
| Loading | The recording, transcript and conversation are read in parallel, but the page waits for all three. One `loading` flag covers both parts. | `getRecordingDetail()` in `queries.ts`, `page.tsx`, `loading.tsx` |
| Chat state | Messages, draft and the answer being written are kept in the screen and start from the loaded messages. | `RecordingDetailScreen.tsx` |
| Layout setting | None. The default language shows the pattern for one kept in the account. | `RecordingSection.tsx`, `actions/profile.ts` |

## Decisions

| # | Question | Decision |
| --- | --- | --- |
| 1 | Phones (below 768 px, where the sidebar becomes a menu) | Two tabs, **Transcript** and **Assistant**. Always, whatever the setting. |
| 2 | Wider screens | The transcript takes the whole page, with a chat bubble floating over it. This is the default, also for existing users. |
| 3 | The other choice | **Side by side**, as today. Where the page is too narrow for it (less than 48rem), it uses the tabs instead of stacking. |
| 4 | Where the choice is kept | In the account (`profiles.assistant_layout`), so it is the same on every device. |
| 5 | Moving the bubble | It can be dragged anywhere on the page area and stays where it is dropped. Its place is kept per browser, since screens differ. |
| 6 | Moving it without dragging | A **Move to next corner** button in the chat window, for keyboards and anyone who can't drag. |
| 7 | The chat window | The bubble starts at the bottom right and the window opens above it. Where there isn't room, it opens on whichever side has it. It moves with the bubble. The transcript stays readable and scrollable behind it. |
| 8 | On opening a recording | Always the Transcript tab, or the bubble closed. |
| 9 | An answer that finishes out of sight | A dot on the bubble or the Assistant tab until it is opened, announced to screen readers. The tab's dot is part of phase 1. |
| 10 | Line length | The transcript card fills the page, but its text stops at about 75 characters a line and is centred. Longer lines are hard to read. Applies wherever the transcript has the whole page (floating chat and tabs), from phase 2. Side by side stays as it is. |
| 12 | Above the tabs | Title and language, then date and duration in one short muted line. |
| 13 | The Assistant tab | No heading or description. **Summarize**, **Action Items** and **Clean Text** stay with the text box. |
| 14 | Bubble over the transcript | Blank space is always left under its end, so the last lines can be scrolled clear. |
| 11 | Dependencies | None new. Dragging uses pointer events. |

## Phase 1: phone tabs and independent loading

```text
┌────────────────────────────┐
│ Biology › Week 3           │
│ Cell Division      English │
│ [ Transcript | Assistant ] │  stays in place
│                            │
│ one view, one scroll       │
│                            │
│ [ Ask about this...    ↑ ] │  Assistant only
└────────────────────────────┘
```

| Area | Change |
| --- | --- |
| `src/server/queries.ts`, `r/[id]/page.tsx` | All three reads still start together. The page waits only for the recording row, which decides the 404, and passes the transcript and conversation on as promises. |
| `RecordingDetailScreen.tsx` | The transcript and assistant each get a `<Suspense>` with their existing placeholder. The chat state moves into the assistant's part, above whatever layout draws it. |
| `src/components/recordings/PastRecording/` | The tabs, styled like the Planner's `ViewSwitch` but with both labels always shown. They replace the stacked layout everywhere it is used today. |
| `RecordingMeta`, `TranscriptContent`, `AIAssistant` | In the tab layout: no card border, less padding, shorter details, and the heights come from the space left instead of `90vh`. |
| `loading.tsx`, `RecordingSkeleton` | The same frame, with the tabs in place. |

- Both views stay mounted, so switching keeps each scroll position, a
  half-typed question and an answer being written.
- `AIAssistant` measures its text box and scrolls to the newest message in layout
  effects. Both measure zero while hidden, so they must run again when it is shown.
- A failed transcript or conversation read still degrades to the placeholder text
  or an empty chat. The promises must not reject, or the whole page would fail.
- A question can be asked before the transcript arrives: `/api/ai/chat` reads it
  itself.

**Tests:** the transcript and conversation held back in turn, with the other one
showing and usable; a failure of each; an unknown id still gives the 404 page. At
390 px: switching keeps the draft, scroll positions and a streaming answer; a
saved conversation opens at its end; no sideways scrolling; keyboard use.
`mobile-layout.spec.ts` expects "stacked" at tablet widths and now expects tabs;
`loading.prod.ts` and the recording baselines change too.

**Success criteria**

- Neither part waits for the other.
- On a phone, both tabs are visible on opening, and only one thing scrolls.
- The text box stays above the on-screen keyboard (checked on a real iPhone and
  Android phone).
- The wide layout looks as it did.
- Full verification and the affected e2e specs pass.

## Phase 2: floating chat

```text
┌─────────┬──────────────────────────────────┐
│ sidebar │ Cell Division                    │
│         │ transcript, full page  ┌───────┐ │
│         │                        │ chat  │ │
│         │                        │       │ │
│         │                        └───────┘ │
│         │                              (●) │  drag anywhere
└─────────┴──────────────────────────────────┘
```

| Area | Change |
| --- | --- |
| `src/lib/recording-chat-position.ts` (new) | Pure helpers: keep the bubble inside the page area, choose the side the window opens on, find the next corner. The place is stored as a share of the area, so it survives a resize. Read and written like `planner/view-preference.ts`, and works where storage is blocked. |
| `PastRecording/FloatingAssistant.tsx` (new) | The bubble and its window, around the existing `AIAssistant`. |
| `RecordingDetailView.tsx` | Chooses tabs, floating or side by side. The side-by-side code stays for phase 3. |
| `loading.tsx`, `RecordingSkeleton` | The full-width transcript, with the bubble in place but disabled. |

- A press that moves less than a few pixels is a click; more is a drag and
  doesn't open the chat. Dragging must not select transcript text or scroll.
- The route's layout is a size container, and in some browsers that makes `fixed`
  elements position against it instead of the screen. The bubble must be drawn
  outside it.
- The chat state stays above the layouts, so resizing across 768 px or closing the
  window loses neither the draft nor an answer being written.
- The window isn't modal. Opening it focuses the text box; Escape or closing it
  returns focus to the bubble. The bubble says whether it is open and whether a
  new answer is waiting. Dialogs and menus open above both.
- The saved place exists only in the browser, so the bubble is drawn after
  hydration.
- With reduced motion, the window appears without animation.

**Tests:** unit tests for the position helpers (edges, small areas, resizing, bad
stored values). E2E: open, ask, close and reopen; drag, reload and find it in the
same place; a drag doesn't open it; shrink the window and it stays on screen;
move and use it by keyboard only; the new-answer dot. Specs that expect the
assistant to be visible at once (`ai.spec.ts`, `limits.spec.ts`,
`loading.prod.ts`, `mobile-layout.spec.ts`, `visual.spec.ts`) open it first; what
they check stays the same.

**Success criteria**

- The bubble and its window can never end up off screen or out of reach.
- The transcript can be read, scrolled and selected with the chat open.
- Everything works by mouse, touch and keyboard, and with a screen reader.
- Phones still get the tabs.
- Full verification and the affected e2e specs pass.

## Phase 3: the setting

### Storage

One new migration, `supabase/migrations/<timestamp>_assistant_layout.sql`:

- `profiles.assistant_layout text not null default 'floating'`, checked against
  `'floating'` and `'side'`.

Users can already read and update their own profile row, so no new policy. The
default gives existing users the floating chat too.

### App

| Area | Change |
| --- | --- |
| `src/lib/validation.ts`, `src/server/actions/profile.ts` | A schema for the two values, and `setAssistantLayout`. |
| `loadProfile()`, `ProfileSettings`, `UserDataProvider`, `UserDataContext` | The profile carries `assistantLayout`. A failed read falls back to floating. |
| `RecordingSettings.tsx`, `RecordingSection.tsx` | A row in the Recording section: **AI assistant**, "How it appears beside a transcript. Phones always use tabs.", with **Floating chat** and **Side by side**. It saves on choosing and says so, like the default language. |
| `RecordingDetailView.tsx`, `loading.tsx`, `RecordingSkeleton` | Follow the setting. It comes with the page, so the wrong layout never flashes. |

**Tests:** the action (signed out, unknown value, database error); the profile
read and its fallback; another user can't read or change the setting, and the
check refuses other values; e2e: choose Side by side, reload, and the recording
page shows it; choose Floating chat again; a failed save puts the old choice
back; at 390 px the tabs show with either choice. Also `supabase/schema.sql`,
`database.types.ts` and `rls_isolation.test.sql` (raise `plan()`).

**Success criteria**

- The choice is the same after a reload and on another device.
- Side by side looks and works as it did before this plan.
- Full verification, the database tests and the affected e2e specs pass.

## Finish

Each phase updates the `docs/agents/` files it affects (`ui.md`, `recording.md`
and `ai.md`; `database.md` in phase 3; the source map in `index.md` when files are
added) and this plan's status line.

**Rollout:** push phase 3's migration **before** deploying the app. `loadProfile()`
reads all settings in one query, so without the new column it would fail and also
fall back on the user's name and default language.

## To verify

- How much independent loading helps. The reads haven't been timed; the gain
  should be largest for transcripts over 1,000 chunks, which take several requests.

## Out of scope

Resizing the chat window, a floating chat on other pages, changes to what the
assistant answers, and links from an answer to a place in the transcript.
