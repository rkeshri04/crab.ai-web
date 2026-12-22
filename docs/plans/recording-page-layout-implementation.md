# Plan: recording page layout

Status: **all three phases done** (still to be checked on real devices: the
on-screen keyboard on phones, and resizing the panel and the sidebar by touch on
a tablet). The direction and the decisions below are
agreed: tabs on phones, an AI panel beside the transcript on wider screens, and a
main sidebar that can be resized and collapsed.

Goal: on `/r/[id]`, give the transcript the room it needs and keep the assistant
one click away, without ever covering the transcript.

Three phases, each of which can ship alone:

1. **Tabs on phones, and each part loading by itself** ([phase 1](#phase-1-phone-tabs-and-independent-loading)).
2. **An AI panel on wider screens** ([phase 2](#phase-2-ai-panel)).
3. **A main sidebar that resizes and collapses** ([phase 3](#phase-3-main-sidebar)).

Nothing here changes Supabase: no migration, no column, no setting.

## Today

| Piece | Now | Code |
| --- | --- | --- |
| Wide page | Transcript card, with a 350 px assistant always beside it. Both are about 90% of the screen's height, and the page scrolls as well. | `RecordingFrame` in `RecordingDetailView.tsx` |
| Narrow page (under 48rem inside the page's padding) | Two tabs that fill the screen. | `RecordingFrame`, `RecordingTabs.tsx` |
| Chat state | Messages, draft and the answer being written are kept above the layout. | `RecordingChat.tsx` |
| Main sidebar | Always 288 px from 768 px up; a menu below that. | `AppLayout.tsx`, `Sidebar.tsx` |
| Remembered layout | None. | |

## Decisions

| # | Question | Decision |
| --- | --- | --- |
| 1 | Phones (below 768 px, where the sidebar becomes a menu) | Two tabs, **Transcript** and **Assistant**, as built in phase 1. |
| 2 | Wider screens | The transcript, with a round chat button at the bottom right of the page area. It opens the assistant as a panel on the right, and the transcript gets narrower to make room. |
| 3 | The panel | Attached to the right edge, as tall as the page area, in the app's own style. Not modal. |
| 4 | The chat button | Fixed in its corner, not draggable. Hidden while the panel is open. |
| 5 | Panel width | 380 px at first, at least 320 px, and never so wide that the transcript's side gets less than 400 px. |
| 6 | Too narrow for both (a page area under 45rem: 400 px + 320 px) | The tabs, whether or not the panel was left open. Collapsing the main sidebar can make enough room. |
| 7 | On opening a recording | The panel is as it was last left; closed the first time. With tabs, always Transcript. |
| 8 | Main sidebar width | 288 px at first, from 220 px to 400 px. |
| 9 | Main sidebar collapsed | A strip of icons, not hidden, so that every page stays one click away. |
| 10 | What is remembered | Both widths, and whether each is open. Per browser, never in the account. |
| 11 | Where it is remembered | One cookie, not `localStorage`: the server can read it, so the first paint is already right and nothing jumps. |
| 12 | A setting for the assistant's look | None. Opening the panel is the side-by-side layout, closing it is the full transcript, and the browser remembers which. |
| 13 | An answer that finishes out of sight | A dot on the chat button or the Assistant tab until it is opened, announced to screen readers. |
| 14 | Line length | The transcript's text stops at about 75 characters a line and is centred in its card. Longer lines are hard to read. |
| 15 | Above the tabs | Title and language, then date and duration in one short muted line. |
| 16 | The Assistant tab | No heading or description. **Summarize**, **Action Items** and **Clean Text** stay with the text box. |
| 17 | Under the transcript | Blank space is left under its end while the chat button is shown, so the last lines can be scrolled clear of it. |
| 18 | Dependencies | None new. Resizing uses pointer events. |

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

## Phase 2: AI panel

```text
closed                                    open
┌─────────┬────────────────────────┐      ┌─────────┬──────────────┬─────────┐
│ sidebar │ Cell Division          │      │ sidebar │ Cell Division│ AI    ✕ │
│         │                        │      │         │              │         │
│         │ transcript, full page  │      │         │ transcript   ┃ chat    │
│         │                        │      │         │              │         │
│         │                    (●) │      │         │              │ [Ask ↑] │
└─────────┴────────────────────────┘      └─────────┴──────────────┴─────────┘
                                                                   ┃ drag to resize
```

| Area | Change |
| --- | --- |
| `src/lib/layout-preference.ts` (new) | Pure helpers: read the cookie (missing, damaged or out-of-range values give the defaults), write it, and keep a width within its limits. |
| `(app)/layout.tsx`, a small provider and context (new) | The server reads the cookie and seeds the provider. The provider holds the current state, since this layout is not rendered again when moving between pages. Changes are saved from the browser. |
| `src/components/ui/resize-handle.tsx` (new) | The edge that is dragged, shared with phase 3. |
| `r/[id]/layout.tsx` | The page area becomes the size container, and the 45rem of decision 6 replaces today's 48rem. The breadcrumbs stay with the transcript. |
| `RecordingDetailView.tsx` | The panel and chat button in `RecordingFrame`, replacing the two cards. The transcript card fills the height, so only it scrolls. |
| `AIAssistant.tsx`, `TranscriptContent.tsx`, `RecordingMeta.tsx` | Lose the `90vh` heights. The panel's header holds the title and the close button. The details wrap when the transcript's side is narrow. |
| `loading.tsx`, `RecordingSkeleton` | The same frame, with the panel open or closed as remembered. The chat button and the panel's controls are disabled. |

- One tree serves the tabs and the panel, as in phase 1, so opening, closing and
  resizing across the limit keep the draft, the scroll positions and an answer
  being written.
- The width shown is the remembered one, cut to what fits. A smaller window
  doesn't overwrite what was chosen on a larger one.
- Opening the panel with the button focuses the text box. A panel that is already
  open when the page loads doesn't take the focus. The close button, or Escape
  from inside the panel, returns the focus to the chat button.
- The chat button says when a new answer is waiting. Dialogs and menus open above
  both it and the panel.
- The resize handle is a `separator` with its current, smallest and largest width.
  Left and Right move it, Home and End go to the limits. Dragging selects no text,
  and its touch area is wider than the line that is seen.
- The width is saved when a drag ends, not while it moves. The transcript follows
  the drag without the conversation being rendered again at each step.
- The cookie holds only widths and open or closed. It isn't tied to the user, and
  being blocked only means that nothing is remembered.
- With reduced motion, the panel opens without animation.

**Tests:** unit tests for the helpers (limits, small areas, damaged cookies). E2E:
open, ask, close and reopen with the draft kept; the open panel overlaps no part of
the transcript's card; resize by mouse and by keyboard, reload and find the same
width; open and closed are both remembered across recordings and a reload, with the
server's HTML already right; the new-answer dot; shrinking the window gives tabs,
and growing it brings the panel back; focus and Escape. Specs that expect the
assistant to be visible at once (`ai.spec.ts`, `limits.spec.ts`, `loading.prod.ts`,
`mobile-layout.spec.ts`, `recording-tabs.spec.ts`, `visual.spec.ts`) open it first;
what they check stays the same. The recording baselines change.

**Success criteria**

- The panel never covers the transcript, at any width.
- Everything works by mouse, touch and keyboard, and with a screen reader.
- A reload shows the same layout at once, without a jump.
- Phones look and work as after phase 1.
- Full verification and the affected e2e specs pass.

## Phase 3: main sidebar

```text
open                              collapsed
┌──────────────────┬────────      ┌────┬──────────────
│ Crab.ai       [«]│              │ »  │
│ Dashboard        │              │ ⌂  │
│ Planner          │ page         │ ▦  │ page
│ CHAT             ┃              │ ✎  │
│ RECORDINGS       │              │ ▤  │
│ Trash            │              │ 🗑 │
│ (A) Alice        │              │(A) │
└──────────────────┴────────      └────┴──────────────
                   ┃ drag to resize
```

| Area | Change |
| --- | --- |
| `layout-preference.ts` and its provider | Also the sidebar's width and whether it is collapsed. |
| `AppLayout.tsx` | The sidebar's width, its resize handle and the shortcut. |
| `Sidebar.tsx`, `SidebarRail.tsx` (new) | A collapse button beside the logo. Collapsed, a strip of about 56 px: expand, Dashboard, Planner, Chat, Recordings, Trash and the account. |
| `AccountMenu.tsx` | A picture-only form for the strip. Its menu is no longer as narrow as its button. |

- In the strip, Dashboard, Planner, Chat and Trash are links to their pages.
  Recordings expands the sidebar with its section open, since the folders have no
  page of their own.
- Every icon has a name for screen readers and a `title` on hover. The active page
  is marked as in the full sidebar; an open folder or recording marks Recordings.
- Cmd+B or Ctrl+B switches between the two. It does nothing below 768 px, on the
  recording session screen or while a dialog is open.
- Collapsing keeps the width for the next time, and which folders are expanded.
  The focus moves to the button that undoes it.
- Dragging stops at the smallest width; it doesn't collapse the sidebar.
- Resizing it with the AI panel open leaves the panel its limits, and falls back to
  the tabs when both no longer fit.
- The phone menu ignores all of this and stays as it is.

**Tests:** unit tests for the added cookie values. E2E: collapse and expand by
button and shortcut; every icon leads where it should; resize, reload and find the
same width, with the server's HTML already right; folders stay expanded; collapsing
it on a window of tabs makes room for the AI panel; the phone menu is unchanged at
390 px; keyboard use. `navigation.spec.ts` and `scrolling.spec.ts` are run again.
The collapse button changes most signed-in desktop baselines, so those are
re-captured and the differences reviewed.

**Success criteria**

- Every page in the sidebar is one click away while it is collapsed.
- The state is the same after a reload, at once and without a jump.
- Long names still shorten properly at the smallest width.
- Full verification and the affected e2e specs pass.

## Finish

Each phase updates the `docs/agents/` files it affects (`ui.md`, `recording.md`
and `ai.md`; the source map in `index.md` when files are added) and this plan's
status line. Only the affected e2e specs are run, not the whole suite.

**Rollout:** nothing special. There is no migration to push, and existing users
start with the defaults: the AI panel closed and the sidebar open.

## To verify

- How much independent loading helps. The reads haven't been timed; the gain
  should be largest for transcripts over 1,000 chunks, which take several requests.
- Resizing the panel and the sidebar by touch on a real tablet.

## Out of scope

Keeping the layout in the account, an AI panel on other pages, a floating or
draggable chat, changes to what the assistant answers, and links from an answer to
a place in the transcript.
