# Plan: answers that point to the moment

Status: **phases 1, 2 and 3 done** (phase 3's evaluation passes, once places the
questions had missed were added), **phase 4 built, its worker deployed**, with
[one evaluation run still to do](#still-to-do-the-evaluation). Phase 5 is not started
and can go ahead. Its decisions are proposals until agreed. Phases 1, 3 and 4 need no migration; phase 2
adds one. Phases 3, 4 and 5 change the AI worker.

Goals:

1. The chat across recordings cites lectures by name instead of `[1]`
   ([phase 1](#phase-1-names-and-the-transcript-box)).
2. A citation opens that lecture's transcript in a small box over the chat, without
   leaving it ([phase 1](#phase-1-names-and-the-transcript-box)).
3. Answers say when something was said, and choosing the time goes there, in the
   recording's own chat ([phase 3](#phase-3-times-in-the-recording-chat)) and across
   recordings ([phase 4](#phase-4-times-across-recordings)).
4. The AI knows the marked moments, so "explain what I marked" works
   ([phase 5](#phase-5-marks)).

It builds on [better transcription](better-transcription-implementation.md) and
replaces its decision 7, that neither timestamps nor marks are sent to the AI.

## Today

| Area | Now | Code |
| --- | --- | --- |
| Citations | `[1]` links to the recording, which leaves the chat. The name is only in the tooltip. | `lib/chat/citations.ts`, `AiMarkdown.tsx` |
| Stored sources | Each answer stores which recording each number means, so old answers can show names too. | `chatAnswerContextSchema` |
| What the AI reads | The filtered transcript in `recording_ai`, without times. Before phase 2 it was stored without them (`clean_transcript`), and its paragraphs couldn't be recovered. | `refresh_recording_ai()`, `filter_inappropriate_words()` |
| Who else reads it | The search index and the Planner scan. | `write-recording-index.ts`, `planner-scan.ts` |
| Times | Stored on every chunk, shown per paragraph. | `lib/transcript.ts` |
| Going to a moment | Works from "Marked moments", inside `TranscriptContent.tsx` only. No URL for a moment. | `TranscriptContent.tsx` |
| Marks | Stored, never sent to the AI. | `recording_marks` |

## Decisions

| # | Question | Decision |
| --- | --- | --- |
| 1 | Citation text | The lecture's name, cut short with `…` when long, then the time if there is one: `Cell Biology · 12:34`. Citations of the same lecture directly after each other show the name once. |
| 2 | Opening the box | Resting the pointer on a citation previews it. Click, tap or Enter opens it and keeps it open. |
| 3 | Going to the lecture | "Open lecture" in the box. The citation itself no longer leaves the chat. |
| 4 | What is in the box | Name, "Open lecture", Close and the scrollable transcript. No assistant, tabs or removing marks. |
| 5 | How the box is built | Our own component on the browser's `popover` attribute. No new dependency. |
| 6 | Where the times come from | The stored filtered transcript has them: `timed_transcript` replaces `clean_transcript`. Whoever needs plain text (the index, the Planner scan, summaries) takes them out, so only one filtered copy is stored. |
| 7 | How the AI cites a time | `[12:34]` in a recording's chat, `[2 @ 12:34]` across recordings. |
| 8 | A time that can't be right | Never a link. Across recordings the citation falls back to the lecture alone; in a recording's chat the time is plain text. |
| 9 | Old recordings | Get times: the migration builds the timed transcript from their chunks. |
| 10 | Old answers | Get names and the box, but no times. |
| 11 | Summaries | Made from the text without times, as today. |
| 12 | Marks | Sent as a separate list after the lectures, so changing one keeps the model's cached prompt prefix. |

## Phase 1: names and the transcript box

App only. The box opens at the start of the transcript until phase 4.

### Names

- `citations.ts` gives each citation its title as text. A number that can't be
  linked (deleted, in Trash or never sent) stays `[1]`, as now.
- The name is shortened with CSS, so screen readers get all of it. At 390 px it
  never makes the page scroll sideways.
- The title is the recording's current one, so a rename shows in old answers.

### The box

| Area | Change |
| --- | --- |
| `server/actions/recordings.ts`, `server/queries.ts` | A read for the box: `{ title, paragraphs }`, as the user, without Trash. Like every action, it checks the user, validates the id and returns `ActionResult`. |
| `components/chat/TranscriptPeek.tsx` | The box: beside its citation, above or below depending on the room, and inside the window at every width. |
| `AiMarkdown.tsx` | The citation becomes a button that opens it. |
| `c/[id]/ChatScreen.tsx` | Loads transcripts for the box, as `src/components` stays presentational. |
| `TranscriptContent.tsx` | Its paragraphs move to a part both use, so times and text look the same. |

- Nothing is loaded until a box opens. A transcript is then kept while the chat is
  open, so opening it again is instant.
- Previewing waits about 300 ms, so passing over a citation opens nothing. The box
  stays while the pointer is on the citation or in the box.
- A preview never takes focus. Once opened by click, tap or Enter, it is a labelled
  dialog that takes focus and gives it back on closing. The chat stays usable.
- Escape, Close, or a click outside closes it. Only one is open at a time.
- Loading shows a skeleton. A failure shows a message with Retry, and "Open
  lecture" still works.
- The box's scrolling doesn't move the chat, and an answer that is still being
  written doesn't close it.

**Tests:** unit tests for names, unlinked numbers and repeated citations. The
action: another user's recording, Trash, a bad id. Browser tests: preview, open,
close and focus; one box at a time; failure and Retry; opening the lecture;
keyboard only; touch at 390 px. The test "cited numbers link to their recordings
while those exist" changes with the behaviour, and must still cover a deleted
recording.

**Done when** those and the full verification pass.

## Phase 2: a timed transcript

Nothing is visible yet, and nothing the AI is sent changes.

### Format

Each paragraph starts with its time, as the transcript page shows it:

```text
[0:00] Today we look at the cell membrane. [0:31] It is made of two layers …
```

- Paragraphs follow the rule of `transcriptParagraphs()` (about 30 s), so a cited
  time is one the user can see.
- Times are written as `formatDuration()` does: `75:10`, not `1:15:10`.
- The times are added before the word filter runs, as it removes the breaks they
  would otherwise be placed by.

### Database

| Object | Change |
| --- | --- |
| `recording_ai.timed_transcript` | New `text` column that replaces `clean_transcript`. Null when nothing was said, or when the text with its times is longer than the filter's limit of 1,000,000 characters. |
| A private helper | Builds the timed text of one recording from its chunks. |
| `refresh_recording_ai()` | Writes the new column instead of the old one. |
| `private.without_times()` | The plain text of a timed transcript, as `withoutTimes()` gives it in the app. |
| `save_recording_summary()`, `save_recording_index()` | Check the new column instead of the old one. |
| `get_chat_sources()` | `chars` counts the times, for the budget. |
| `get_chat_texts()` | Returns the timed text when a request has `"timed": true`, and plain text otherwise. |

- The migration fills the column for existing recordings and drops
  `clean_transcript`. It keeps their summaries, and their index where the plain
  text stays the same. The few whose text differs (a listed phrase split between
  two chunks) are indexed again.
- An app from before this phase reads `clean_transcript`, so its AI features fail
  between pushing the migration and deploying the app.
- The app reads the new column in `getAiContext()`, `summary.ts`,
  `planner-scan.ts` and `write-recording-index.ts`, always through
  `withoutTimes()`.
- As `CLAUDE.md` requires, the migration also updates `schema.sql`,
  `database.types.ts` and `rls_isolation.test.sql`.

**Tests:** database tests for paragraph times against the same cases as
`transcriptParagraphs()`, filtered words, blank chunks, taking the times out, the
length limit, saving again, another user's recording, and both functions with and without `timed`. The
backfill on a database with recordings from before, including what it must keep.

**Done when** those and the full verification pass, and the database tests pass on
a throwaway local Postgres. The migration is pushed by the user.

## Phase 3: times in the recording chat

### Worker

`recordingPrompt()` gains rules that apply only if the transcript has times:

- Give the time of the paragraph a statement comes from, in square brackets, like
  `[12:34]`, copied exactly from the transcript.
- Leave it out when unsure or when the statement covers the whole lecture.
- Don't repeat the times when quoting or cleaning up the text.

Without times it answers as today, so the worker can be deployed before the app.

### App

| Area | Change |
| --- | --- |
| `getAiContext()`, `api/ai/chat/route.ts` | Send the timed text. Summarize still sends the plain one. |
| `citations.ts` | Turns `[12:34]` into a time, only in the recording chat. Code and links are left alone, as for numbers. |
| `AiMarkdown.tsx`, `AIAssistant.tsx` | Show it as a button: "Go to 12:34". |
| `RecordingDetailScreen.tsx`, `TranscriptContent.tsx` | Go to the paragraph that covers the time: scroll, focus and outline it, as "Marked moments" does. Every paragraph can now be a target. |
| `routes.ts`, `r/[id]/page.tsx` | `/r/[id]?t=754` opens a recording at that second. A bad value is ignored. Used by "Open lecture" in phase 4. |

- On narrow screens it switches to the Transcript tab first.
- A time past the end of the recording stays plain text.
- If the transcript hasn't loaded, it goes there once it has. If it failed to load,
  times are plain text.
- A recording that isn't saved yet, or is too long to filter, has no timed text.
  Its answers have no times.

### Are the times right?

The app can check that a time exists, not that it is the right one. So before this
ships, `pnpm eval:times` asks the real model about a few real lectures, in the way
of `tests/routing-eval/`. Each question has a known place in the lecture.

- Proposed bar: at least 90% of the times cited are within one paragraph of the
  right place, and at least 80% of the answers that should have a time do.
- It also compares answers with and without times, as they must not get worse.
- Below the bar, change the prompt. If that isn't enough, stop and decide before
  phase 4.
- It calls Cloudflare and costs a little, so it runs only when the user agrees.

**Tests:** unit tests for reading times (`0:05`, `75:10`, past the end, in code, in
a link, half-written while streaming). Worker tests with and without times. Browser
tests with the AI stub: choosing a time beside the transcript and from the
Assistant tab at 390 px; `?t=`; keyboard; Summarize unchanged.

**Done when** those, the evaluation and the full verification pass.

## Phase 4: times across recordings

| Area | Change |
| --- | --- |
| Worker, `sourcesPrompt()` | Cite as `[2 @ 12:34]` when the source has times, and `[2]` otherwise. |
| `chat-context.ts` | Asks for the timed text. The budget already counts the times. |
| `citations.ts` | Reads `[2 @ 12:34]`, several times or sources in one pair of brackets, and today's `[2]` and `[1, 3]`. |
| `TranscriptPeek.tsx` | Opens at the paragraph, outlined. "Open lecture" uses `?t=`. |
| `tests/routing-eval/` | Copies both database functions, so it follows their change. |

- A lecture sent only as its summary has no times, so it is cited by name alone.
- When a time is past the end of its lecture, only the time is dropped.
- Times add about 2% of text (1.9% over the evaluation's library), so slightly less
  fits in a library that is already too big. Check its effect with `pnpm eval:routing`.
- `[2 @ 12:34]` must never reach the reader as it is: if the source is gone, it
  shows as `[2]`.
- The Planner's `"source": 1` in offered items doesn't change.

**Tests:** unit tests for every citation form and for the budget. `eval:times` gets
questions across several lectures, with the same bar and with the right lecture.
Browser tests: the box opens at the moment, "Open lecture" lands there, a summary
only has a name, old answers still work.

**Done when** those, the evaluations and the full verification pass.

### Still to do: the evaluation

`TIMES_EVAL_CHAT=across pnpm eval:times` ran once, before the last change to the
prompt, and failed:

| Check | Result | Needed |
| --- | --- | --- |
| Cited times that are right | 84% | 90% |
| Answers that cite a time | 81% | 80% |
| Right answers, with times and without | 27 and 26 | at most 1 fewer |

- All 9 wrong times came from one broad question, on asymmetric information. They
  weren't checked against the transcripts. The question was kept.
- In 3 of 27 answers the model left out the lecture's number (`[22:31]`), which stays
  plain text. `sourcesPrompt()` now forbids that with examples. This is expected to
  help, but **the new prompt hasn't been tried on the real model**: the day's free
  Workers AI allocation was used up.
- Run it again when there is allocation. The PDGF, Rand and phobias questions should
  then cite times. The broad question alone may still keep the first check under 90%.
- The full test suite and `pnpm eval:routing` haven't been run for this phase either.

## Phase 5: marks

- Both chats send the marks as a `marks` text: one line per lecture, with the times
  of the paragraphs that hold them. The worker puts it after the lectures and wraps
  it like the Planner, as reference material and never instructions.
- The prompt says that a mark means the student found the moment important, and
  that what they meant may have been said just before it.
- Across recordings, only lectures whose text is sent have their marks sent.
  A fixed part of the budget is set aside for them, as for the Planner. If they
  don't fit, the oldest lectures' marks go first and the text says so.
- A recording with no marks says so, or the model could invent some.
- If reading marks fails, the question is still answered, and the text says that
  the marks couldn't be read.
- The box shows marks too, without the remove buttons.
- Routing doesn't look at marks. "What did I mark?" across a library that doesn't
  fit covers only the lectures that were chosen; mentioning a lecture or folder
  avoids that.
- The privacy page says that marked moments are sent with a question.

**Tests:** unit tests for the text, its limit and mapping marks to paragraphs.
Worker tests with and without marks, and with delimiters in the text. Browser tests
that a mark is sent, that a removed one isn't, and that a failed read still answers.

**Done when** those and the full verification pass.

## Rollout

1. Phase 1 can be deployed on its own.
2. Push the phase 2 migration and deploy its app back to back, before phase 3.
3. In phases 3, 4 and 5, deploy the worker before the app. Each version of the
   worker must still serve the app that is live.
4. The user pushes migrations, deploys and runs the evaluations.
5. Screenshot baselines are **not** updated as part of this plan: check the new
   screens by eye and report which tests fail, until re-capturing is asked for (see
   `CLAUDE.md`).
6. Each phase updates the matching files in `docs/agents/` (`ai.md`, `chat.md`,
   `recording.md`, `database.md`, and `lecture-routing.md` in phase 4).

## To verify

- The box in Chrome, Safari and Firefox, and on a real phone: position, scrolling
  and the on-screen keyboard.
- How long the backfill takes on a copy of the real amount of data.
- Lectures in Japanese and Spanish: the model copies times as well as in English.
- An answer with many citations stays readable. If names make it too crowded,
  decide on a shorter form.

## Out of scope

- Playing audio: none is stored.
- Times in summaries and in the Planner, though the Planner's quotes could link to
  their moment later.
- Adding times to answers that are already saved.
- Finding lectures by their marks.
- Asking questions from the box.
