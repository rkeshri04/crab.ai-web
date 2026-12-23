# Plan: better transcription, timestamps and marked moments

Status: **phases 1 to 5 done**, phase 6 not started. The phase 5 migration is not
pushed yet. Decisions are proposals until agreed. Phases 1 to 4 need no database
change; phase 5 adds a migration.

Goals, without a new setting or question for the user:

1. Recognition fits the user's accent, recovers from more failures and says when
   speech was lost ([phases 1](#phase-1-regional-accents) and
   [2](#phase-2-failures-and-gaps)).
2. The live transcript is easy to follow ([phase 3](#phase-3-live-transcript)).
3. A saved transcript shows when things were said ([phase 4](#phase-4-timestamps)).
4. One button marks a moment during a lecture, to find it again later
   ([phases 5](#phase-5-storing-marks) and [6](#phase-6-marks-on-screen)).

It builds on [reliable speech recognition](speech-reliability-implementation.md)
and keeps its decisions: the browser's own engine, no audio stored or uploaded, no
new dependency. `docs/agents/recording.md` describes the recorder in detail.

## Today

| Area | Now | Code |
| --- | --- | --- |
| Accent | Each language has one fixed region: English is always `en-US`, Spanish `es-ES`. | `speechApi.ts` |
| Gaps | Only sleep and hangs are reported. After a network or microphone failure the warning disappears, and nothing says that speech was lost. | `recorder.ts`, `gap.ts` |
| Repeated hangs | The same engine is retried. Only being offline or two network errors lead to on-device recognition. | `handleLiveTranscribe.ts` |
| Failed starts | A recognizer that never gets audio isn't noticed: the stall watch needs the level meter, which first opens on the recognizer's `onaudiostart`. | `handleLiveTranscribe.ts`, `micLevel.ts` |
| Live transcript | One paragraph that doesn't scroll by itself. Words that may still change look like the rest. | `TranscriptArea.tsx` |
| Saved transcript | Every chunk is stored with its times, but `joinTranscript()` returns only text. | `lib/transcript.ts`, `server/queries.ts` |
| Marks | None. | |

## Decisions

| # | Question | Decision |
| --- | --- | --- |
| 1 | Choosing the accent | Automatic, from `navigator.languages`. No region picker. |
| 2 | Region not supported | Fall back to today's region for the rest of the recording, without showing an error. |
| 3 | When hangs lead to on-device | After two in a row with no result between them, if the language pack is installed. |
| 4 | Way back after hangs | One try on the server after 5 minutes, as no `online` event will come. If the server hangs twice again, stay on the device. |
| 5 | Gaps | Shown on the recording screen only, as today. |
| 6 | Timestamps | One per paragraph (about 30 s), always shown. Plain text, as there is no audio to jump to. |
| 7 | What the AI reads | Unchanged. Neither timestamps nor marks are sent. |
| 8 | What a mark is | A time in the recording, to the second. No label, note or colour. |
| 9 | Where marks are stored | A table of their own, not in `chunks`, whose text goes to the AI, the filter and the search index. |
| 10 | Removing a mark | On the saved recording's page only, so the recording screen gains just one button. |
| 11 | A mark that can't be uploaded | Never blocks Stop & Save. It stays on the device and is uploaded later. |

## Phase 1: regional accents

| Area | Change |
| --- | --- |
| `speechApi.ts` | A pure `speechLocale(language, preferred)`: the first of the browser's languages with the same base language and a two-letter region (`en-IN`, `es-MX`), otherwise the default in `SPEECH_LOCALES`. |
| `handleLiveTranscribe.ts` | Uses it for each recognizer. Falls back to the default region after `language-not-supported`, or after a hang if that region has never given a result. Only a failure of the default region is shown as a problem. A language change starts over. |
| `onDeviceSpeech.ts` | Language packs are per region. Checks the regional and the default pack together, and picks an installed one first, then one that can be downloaded, the regional one first in each case. |
| `useOfflineSpeechOffer.ts` | Carries the region found by the check into the download. |

- `install()` must still run straight from the click, so the region is decided
  before the dialog opens.
- The recognizer must use the region of the pack that is installed, which may
  differ from the one used on the server.
- A refused download stays remembered per language, so nobody is asked again.
- The recording's stored language stays `en`, `es` and so on.
- **Limit:** someone in India whose browser is set to US English still gets
  `en-US`. Fixing that needs a setting (see [Out of scope](#out-of-scope)).

**Tests:** the choice of region (exact match, no region, `es-419`, other languages
first, empty list); the silent fallback, once; an error when the default fails
too; regional and default packs; the download starting from the click.

**Done when** those and the full verification pass.

## Phase 2: failures and gaps

### Lost speech after a failure

- A failure opens a gap when speech stops being transcribed. It closes when the
  recognizer works again, and is then reported through `onGap`.
- One outage is one gap, even if its error changes or it takes many retries.
- Under 3 seconds isn't reported.
- Muting and changing language close it: no speech is expected after that. If the
  computer sleeps, it closes where the sleep begins, so no stretch is reported
  twice.
- `gap.ts` gets the cause `"outage"`: "speech recognition wasn't available". The
  heading stays "may be missing", as nobody may have been speaking.

### Repeated hangs

- `handleLiveTranscribe.ts` counts hangs since the last result. The second asks
  for on-device recognition, through the existing `switchToOnDevice()`.
- Two hangs in a row on the device count as its failure, and it goes back to the
  server as it does for other on-device errors.
- After a switch caused by hangs, the server is tried once more after 5 minutes,
  the way `reconnected()` does it, so the last words are kept. Music can look like
  a hang, and without this it would leave the rest of a lecture on the less
  accurate engine.
- The notice in `RecordingStatus.tsx` says "The speech service isn't responding,
  so this device is transcribing. It may be less accurate.", which is true for
  hangs and network failures.

### A recognizer that never starts

- With no `onaudiostart` or result within 10 seconds of `start()`, the recognizer
  is dropped, the problem is shown as `failed`, and it is retried with the usual
  growing pause. It counts as a hang.
- The time only runs once microphone access is known to be granted: the
  Permissions API says so, or an earlier recognizer had audio. The permission
  prompt may stay open as long as the user likes.
- `WORKING_AFTER_MS` must count from `onaudiostart`, not from `start()`.
  Otherwise the problem would be cleared after 5 seconds by a recognizer that
  hears nothing.

**Tests** (fake timers, in `speech.test.ts` and `gap.test.ts`): each rule above;
results between hangs reset the count; no switch without a pack; no endless
switching between engines; an open permission prompt is never timed out; stopping,
muting and changing language cancel the timers. A browser test that a failure
leaves a gap notice, announced once.

**Done when** those and the full verification pass.

## Phase 3: live transcript

| Area | Change |
| --- | --- |
| `handleLiveTranscribe.ts` | `onTextUpdate` hands over final and interim text separately. Final text starts a new paragraph after about 30 s, using the length `lib/transcript.ts` uses. |
| `recorder.ts`, `RecordingSession.tsx` | Pass both on. |
| `TranscriptArea.tsx` | Shows paragraphs, with interim words in the muted colour. Follows the newest text while the view is at the bottom, and stops when the user scrolls up. |

- Following works as in `ChatMessages.tsx`. Scrolling back to the bottom resumes
  it; there is no extra button.
- The transcript can be focused and scrolled with the keyboard. It is not a live
  region: a screen reader would talk over the lecture.
- Interim words must keep enough contrast in every theme.
- A resumed recording keeps its paragraphs, and opens at the newest text.
- Paragraphs may break slightly differently once saved, as those follow the
  stored chunks.

**Tests:** unit tests for final and interim text and for paragraphs. Browser
tests: it follows new text, stays put after scrolling up, resumes at the bottom,
and works at 390 px and by keyboard.

**Done when** those and the full verification pass.

## Phase 4: timestamps

| Area | Change |
| --- | --- |
| `lib/transcript.ts` | `transcriptParagraphs(chunks)` returns `{ startTime, text }[]`. `joinTranscript()` is built on it and returns exactly what it does now. |
| `server/queries.ts` | `getRecordingDetail()` hands on the paragraphs instead of a string, still as a promise that never rejects. |
| `RecordingDetailScreen.tsx`, `TranscriptContent.tsx` | Show each paragraph under its time (`12:34`), small and muted. No paragraphs shows `NO_TRANSCRIPT`, as today. |

- Recordings made before this get timestamps too, as their times are stored.
- The time sits above its paragraph at every width, so 390 px needs no separate
  layout.
- Times are left out when text is selected and copied (`select-none`), but screen
  readers can read them.
- Recovery, the AI's fallback transcript and the export keep using
  `joinTranscript()`.

**Tests:** paragraph times, blank chunks, and `joinTranscript()` unchanged on the
existing cases. Browser tests: times on a saved recording, an empty one, one over
an hour, 390 px.

**Done when** those and the full verification pass.

## Phase 5: storing marks

Nothing is visible yet.

### Database

A new migration adds `recording_marks`:

| Column | |
| --- | --- |
| `recording_id` | `uuid`, references `recordings`, `ON DELETE CASCADE` |
| `at_seconds` | `integer`, 0 to 86,400, as for a recording's length |
| `created_at` | `timestamptz`, default `now()` |

- The primary key is `(recording_id, at_seconds)`. Sending a mark again changes
  nothing, and two presses in one second are one mark.
- RLS allows select, insert and delete through the parent recording's owner, as
  for `chunks`. There is no update: `anon` gets nothing, and `authenticated` may
  insert only `recording_id` and `at_seconds`.
- Account deletion and Delete forever reach it by cascade.
- As `CLAUDE.md` requires, the migration also updates `schema.sql`,
  `database.types.ts` and `rls_isolation.test.sql`, including its deletion test.

### Server

| Action | Does |
| --- | --- |
| `addMarks({ recordingId, marks })` | Inserts up to 500 marks, ignoring those already there. Accepts recordings that are already saved or in Trash, so late marks aren't lost. |
| `removeMark({ recordingId, atSeconds })` | Deletes one. One that is already gone counts as removed. |

`finalize_recording` doesn't change.

### On the device

| Area | Change |
| --- | --- |
| `indexedDb.ts` | Version 3 adds a store for marks not uploaded yet. The chunk store is left as it is. `localRecordingIds()` includes recordings that only have marks. |
| `recordingStore.ts`, or a small `markQueue.ts` beside it | Keeps marks in memory too, so they survive IndexedDB failing. A mark is deleted locally once the server has it. |
| `recorder.ts` | `mark()` queues the current time and returns it. Marks are uploaded with the periodic flush, and before Stop & Save finishes. |
| `recovery.ts` | Uploads leftover marks, for saved recordings too. |

- `recorder.save()` clears the chunks as today, but only marks that were
  uploaded. The local copy goes completely when a recording is deleted for good.
- Failing to upload marks must not hold back chunks, or the reverse.
- An older tab may block the upgrade to version 3. That is the existing "can't
  keep a copy on this device" case: text and marks are still uploaded.

**Tests:** database tests for another user's marks, `anon`, both limits of the
time and the cascade; the actions; the queue offline, on retry, without IndexedDB
and after a failed upload at save; recovery of a recording with only marks; the
upgrade from version 2 keeping queued chunks.

**Done when** those and the full verification pass, and the database tests pass on
a throwaway local Postgres. The migration is pushed by the user.

## Phase 6: marks on screen

### While recording

- One round button in the empty column left of the wave, matching the mute button:
  a flag, named "Mark this moment".
- Pressing it confirms with "Marked at 12:34" for a few seconds, in a status
  region that is always present, so it is announced and nothing moves.
- It works while muted and during speech problems, as the clock carries on. It is
  disabled when nothing is being recorded.

### On the saved page

- `getRecordingDetail()` reads the marks alongside the chunks. If that fails, the
  transcript is shown without marks.
- A mark belongs to the last paragraph that starts at or before it, or to the
  first one if it is earlier. That paragraph shows a flag and the mark's time, not
  only a colour.
- With at least one mark, a **Marked moments** row above the text lists their
  times. Choosing one scrolls to its paragraph and focuses it. With none, the row
  isn't there.
- Each mark has a remove button, named with its time. The mark disappears at once
  and returns with a message if removing fails. Focus moves to the next mark, or to
  the transcript.
- A recording with marks but no text still lists them.

### Export

"Export my data" adds the times to a recording's details (`- Marked: 12:34,
40:10`), only when there are any.

The privacy page's list of what is stored should mention marks, if its wording
doesn't already cover them.

**Tests:** unit tests for matching marks to paragraphs and for the export. Browser
tests: mark, save, find and jump to it; mark while muted; mark offline; remove,
and a failed removal; a removed mark stays gone after leaving and coming Back;
keyboard, screen reader names and 390 px.

**Done when** those and the full verification pass.

## Rollout

1. Phases 1 to 4 can each be deployed on their own.
2. Push the phase 5 migration before deploying phase 5 or 6.
3. Phases 2, 3, 4 and 6 change screens. Their screenshot baselines are **not**
   updated as part of this plan: check the new screens by eye and report which
   tests fail, until re-capturing is asked for (see `CLAUDE.md`).
4. Each phase updates the matching files in `docs/agents/`. Phase 5 also updates
   `docs/architecture.md`, as it adds a table.

## To verify

In real browsers, as the tests use a fake recognizer:

- `en-IN` or `en-GB` in Chrome, Edge and Safari: which are accepted, and what
  happens with one that isn't. No published list was found.
- `onaudiostart` fires in Chrome, Safari and Firefox. If one never fires it, the
  start timeout must be off there, or a quiet room would cause restarts.
- Leaving the permission prompt open for a minute, then allowing it.
- Two hangs in Chrome with the pack installed: the switch, and the return after 5
  minutes.
- Music or a video for a minute doesn't leave the recording worse off.
- A 60-minute lecture, still open from the
  [earlier plan](speech-reliability-implementation.md#to-verify): the number of
  restarts doesn't grow, and the live transcript stays smooth.

## Out of scope

- Storing audio, transcribing on a server, or filling in gaps afterwards.
- Gap markers in the saved transcript.
- A setting for the accent.
- Course vocabulary, which appears to need on-device recognition.
- Marks or timestamps in summaries and AI answers. Both change what the AI reads
  and need their own decision.
- Notes on marks, editing a transcript, playing audio.
- Overlapping recognizers fed from our own microphone track.
