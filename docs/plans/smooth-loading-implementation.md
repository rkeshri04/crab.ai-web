# Plan: smooth loading

Status: **phases 1 and 2 done**; phase 3 not started. The loading screens are
tested on a production build (`pnpm e2e:loading`). `/recording`'s is rarely seen,
as nothing preloads that page. On a production build, a
link left idle for over 5 minutes is preloaded again only once the pointer is on
it, so a touch there waits for the server, with the bar showing.

Goal: every click visibly does something at once, and a page that is still
loading looks like the page that is coming. Today the old screen stays up,
unchanged, until the server answers, and then the new one appears suddenly.

Four changes, in three phases, each shippable on its own:

1. **Feedback on every navigation** ([phase 1](#phase-1-feedback-and-preloading)).
2. **Real links, so pages are preloaded** ([phase 1](#phase-1-feedback-and-preloading)).
3. **A loading screen shaped like its page, on every route** ([phase 2](#phase-2-loading-screens)).
4. **Buttons that say they are working** ([phase 3](#phase-3-busy-buttons)).

## Today

| Piece | Now | Code |
| --- | --- | --- |
| Sidebar items | Buttons that call `router.push()`, so Next.js doesn't preload the folder, recording or chat behind them. Only the clicked item's highlight changes. | `AppShell.tsx`, `Sidebar*.tsx`, `AccountMenu.tsx` |
| Fixed pages | Preloaded once, when the app opens. That lapses after 5 minutes or on any `router.refresh()`, and isn't repeated. | `AppShell.tsx` |
| Recording cards | A `div` with `onClick`: no preloading, no sign of the click, and the keyboard can't reach it. | `RecordingCard.tsx`, `DashboardScreen.tsx` |
| Folder cards, chat list, breadcrumb menus | Already links, so preloaded, but they show nothing if the preload isn't ready. | `FolderCard.tsx`, `ChatList.tsx`, `CrumbMenu.tsx` |
| `/` and `/recording` | No loading screen, so the old page stays until the new one is ready. | `src/app/(app)` |
| Other loading screens | `/r/[id]` and `/f/[id]` draw the page from cached data, or nothing if it isn't cached. `/planner`, `/trash`, `/chat` and `/c/[id]` show a line of text. | `loading.tsx` files |
| Submit buttons | Grey out. No spinner, and most keep the same label. | users of `useSubmit()` |

Measured in a throwaway app with the same Next.js version and click code, with
made-up delays (300 ms in the proxy, 700 ms in the page). The real app hasn't
been timed.

| Case | Loading screen after | Page after |
| --- | --- | --- |
| Preloaded, production build | 21 ms | 1.0 s |
| Not preloaded, production build | about 330 ms | 1.0 s |
| No `loading.tsx`, production build | never | 1.0 s |
| Preloaded, `next dev` | 363 ms | 1.1 s |

Preloading made no difference under `next dev`. The feedback in phase 1 is
therefore needed even where links are preloaded, and preloading can only be
judged on a production build.

## Decisions

| # | Question | Decision |
| --- | --- | --- |
| 1 | What shows that a navigation has started | A thin bar at the top of the screen, plus a pending look on the clicked card or row. |
| 2 | When the bar shows | After about 100 ms, so a preloaded page doesn't flash it. The clicked item changes at once. |
| 3 | When it ends | When the new page or its loading screen is on screen. From there the loading screen takes over. |
| 4 | How navigations are tracked | One shared `navigate()` and one link component that uses it. No page keeps its own state for this. |
| 5 | What is preloaded | Links on screen, which is Next.js's default. No list of pages to warm by hand, except Settings, which is behind a menu. |
| 6 | What a loading screen shows | Real data where the browser already has it, skeletons for the rest. |
| 7 | Busy buttons | A spinner and a word for what is happening ("Creating…"). |
| 8 | Reduced motion | No moving bar, pulse or spin; the state still shows. |
| 9 | Dependencies | None new. |

## Phase 1: feedback and preloading

| Area | Change |
| --- | --- |
| `src/context/`, `AppShell.tsx` | A navigation context with `navigate(href)` and the pending path. It takes over the transition and `useOptimistic` that `AppShell` has now. It must also cover `/recording`, where `AppShell` renders only the page. |
| `src/components/layout/` | `NavigationProgress` (the bar) and `AppLink`: a Next.js `<Link>` that preloads as usual and hands a plain click to `navigate()`. Opening in a new tab keeps working. |
| `Sidebar`, `SidebarChats`, `SidebarFolders` | Destinations become `AppLink`. Expand and collapse stay buttons. The phone menu still closes on a click. |
| `AccountMenu` | Settings goes through `navigate()`, and its preload is renewed when it lapses. |
| `RecordingCard`, `FolderCard`, `ChatList`, `CrumbMenu` | `AppLink`, with the pending look. The recording card's three-dots menu stays beside the link, not inside it. |
| `DashboardScreen`, `ChatHomeScreen`, `RecoveryProvider`, `FolderActionsProvider`, `ChatActionsProvider`, `/recording` | `router.push()` and `router.replace()` between pages go through the shared navigation. `replace` stays `replace`: the recording page's leave guard depends on it. |

`router.refresh()` is not a navigation and doesn't show the bar.

**Tests:** e2e with the page request held back: the bar and the pending item
show, and both go when the page arrives; a second click while the first is
loading ends on the second page; a failed request doesn't leave the bar
running; a recording card opens with Enter; the phone menu. Existing specs that
look for sidebar destinations as buttons now look for links; what they check
stays the same.

**Success criteria**

- With the response held back, every way of opening a page (sidebar, cards,
  breadcrumbs, Settings, starting a recording) changes something on screen
  within 100 ms and shows the bar soon after.
- On a production build, the network panel shows visible folders, recordings and
  chats being preloaded, and clicking one shows its loading screen without
  waiting for the server.
- Preloading still works after 5 minutes and after a `router.refresh()`.
- Every destination works by keyboard, in a new tab, and at 390 px.
- Full verification and the affected e2e specs pass.

## Phase 2: loading screens

| Route | Loading screen |
| --- | --- |
| `/` | New: the dashboard from the data the browser already has, actions held back, as `/f/[id]` does. |
| `/recording` | New: a full-screen "Starting…", without the sidebar. |
| `/planner`, `/trash` | The real header, with skeleton rows instead of the text. |
| `/chat` | A skeleton of the heading, composer and list. |
| `/c/[id]` | A chat this tab has asked something in still shows at once; any other gets skeleton messages and a composer. |
| `/r/[id]` | As now, with skeleton lines for the transcript, and a whole skeleton instead of nothing when the recording isn't cached. |
| `/f/[id]` | As now, and a skeleton instead of nothing when the folder isn't cached. |
| `/settings` | As now: it already shows the page itself. |

- `/` can't simply get `(app)/loading.tsx`: that would wrap every other route
  too. Its page moves into a route group of its own (`(app)/(home)/`), which
  leaves the URL as it is.
- The skeletons are built from the existing `Skeleton`, with shared pieces in
  `src/components`. They are hidden from screen readers, which get one
  `role="status"` message instead.
- Comments in the `loading.tsx` files that promise "the moment it is clicked"
  are corrected to what is true.

**Tests:** e2e for each route with the response held back: its own loading screen
shows and is replaced by the page; an uncached folder and recording don't show a
blank page; an unknown id still gives the 404 page. Screenshots of the new
loading screens on desktop and at 390 px.

**Success criteria**

- Every route under `(app)` has a loading screen, and none is blank or only a
  line of text, except `/recording`.
- Headers and main columns stay in place when the page replaces its loading
  screen, on desktop and at 390 px.
- A screen reader hears one loading message per page.
- No loading screen offers an action that is lost when the page arrives.
- Full verification and the affected e2e specs pass. Baselines change only where
  intended, and the differences have been reviewed.

## Phase 3: busy buttons

| Area | Change |
| --- | --- |
| `components/ui/button.tsx` | A busy state: spinner, busy label, `aria-busy`, and no second click. The width doesn't jump. |
| `ActionDialog` | Takes a busy label, so the rename, move and delete dialogs built on it get it together. |
| Other dialogs and forms | `NewFolderModal` ("Creating…"), `NewRecordingModal` ("Starting…"), `AddItemDialog`, `ItemDetails`, the password forms and sign-in. |
| Actions in a page | Restore and Empty Trash, Resume and Finish of an unfinished recording, "Show more" in the chat list. Only the button that was pressed spins; the others are only disabled. |

The chat composer already shows that an answer is coming and stays as it is.
`useSubmit()` still decides when something is busy.

**Tests:** e2e with the action held back: the label and spinner show, a second
click sends nothing, and a failure brings back the normal label with the error.
The design system page shows the busy state, and its baseline is updated.

**Success criteria**

- Every button that waits for the server says so within 100 ms of the click.
- Pressing twice never sends the action twice.
- After an error the button works again and the message is shown.
- With reduced motion, the label alone makes the state clear.
- Full verification and the affected e2e specs pass.

## Finish

Each phase updates the `docs/agents/` files it affects (`ui.md`, and the source
map in `index.md` when files are added) and this plan's status line. There is no
migration, so rollout is only the app.

## To verify

- How the real app's wait divides between the session check, the database and the
  network. If the server is the slow part, that is a plan of its own: this one
  makes the wait visible, and shorter only through preloading.
- What preloading every visible link costs with a full sidebar, since each
  request passes through the proxy. If it is too much, preload on hover and focus
  instead (decision 5).

## Out of scope

Faster queries, caching pages in the browser between visits, page transition
animations, and the landing and legal pages, apart from the sign-in button.
