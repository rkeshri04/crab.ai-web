# Plan: reliable speech recognition

Status: [Phase 1](#phase-1-stall-watchdog),
[Phase 2](#phase-2-show-the-gap-tune-safari)'s gap notice and
[Phase 3](#phase-3-chrome-on-device-fallback) are built, and their automated
checks pass. [Phase 0](#phase-0-measure) was skipped. The manual browser runs and
the Safari tuning are still to do, together with
[Phase 4](#phase-4-finish) at the end.

Goal: live transcription loses less text when the browser's speech recognition
hangs, and the user can see when it did. Recognition stays the browser's own
Web Speech API. This plan adds a layer around it and does not replace it.

See [architecture.md](../architecture.md) for how recording works today and
`docs/agents/recording.md` for the details of the recorder.

## Decisions

| # | Question | Decision |
| --- | --- | --- |
| 1 | Engine | The browser's Web Speech API. No model of our own (no WASM, no download). |
| 2 | Server transcription | None. No audio leaves the device. |
| 3 | Storing audio | None. Audio that can't be turned into text later protects nothing, so there is no queue, no Opus and no cleanup. If a model or server is ever added, this is the first thing to revisit. |
| 4 | Speakers | No diarization. A lecture has one main voice. |
| 5 | Browsers | Chrome must work. Safari should work, with more tolerance for restarts. Firefox 160 and later uses its own on-device engine through the same code. |
| 6 | Dependencies | None new. |
| 7 | Cause before cure | Phase 0 was to measure why recognition stops, and Phase 3 to depend on it. Phase 0 was skipped and Phase 3 built anyway. |

## Where we start

| Piece | Today |
| --- | --- |
| Recognizer | `handleLiveTranscribe.ts` wraps `SpeechRecognition` (continuous, interim results) and replaces it when `onend` fires. |
| Restarts | 100 ms after a normal end. After an error, 1 s, doubling to 30 s, and at once when the browser is back online. |
| Last words | Stop, leaving and a language change wait up to 3 s for the final result. Unfinalized words are kept as heard. |
| Sleep | `sleepWatch.ts` notices timers firing far too late, the recorder replaces the recognizer, and the screen shows the gap (`onGap`). |
| Blind spot | If the recognizer goes quiet without `onend` or an error, nothing notices. Speech after that point is lost until the user does something. |

## Design

### What counts as a stall

Our own microphone level shows speech, but the recognizer has delivered no
result (interim or final) for a while. Silence is not a stall: a quiet room
produces no results and that is correct.

Speech is a sound louder than the room with the pitch of a voice, so typing and
knocks don't count. It comes from a second microphone stream read through an
`AnalyserNode`.
Nothing is recorded or stored, and nothing leaves the page.

### What happens on a stall

1. The recognizer is dropped with `abort`. Interim words are kept as heard.
2. A new recognizer starts after a short pause (not at once; reports say a quick
   restart often fails again).
3. Repeated stalls back off, as errors do today, so there is no tight restart
   loop.
4. The stretch is reported as a gap on screen, through the existing `onGap` path.

A new recognizer never hears earlier audio again, so nothing needs
de-duplicating.

### Diagnostics

A small log of recognition events (results, ends, errors, stalls, online and
offline), with times. It stays on the device: a ring buffer in memory, printed to
the console, and read from the console or copied by hand. It is off unless a
`localStorage` flag is set. It contains no transcript text.

The log is **temporary**. It exists to measure in Phase 0 and to tune Phases 1
to 3, and [Phase 4](#phase-4-finish) removes all of it, so nothing is left
printing to the console.

## Phase 0: measure

No change in behaviour.

| Area | Change |
| --- | --- |
| `src/lib/recording/speechLog.ts` | The event log above: a ring buffer, the flag, a `dump()`. Pure and testable. |
| `handleLiveTranscribe.ts` | Writes events to the log: result, end, error (with its code), start, restart reason. |
| `recorder.ts` | Writes online/offline and visibility changes. |

Then record several real lectures in Chrome, Safari and Firefox and read the
logs. The spike below goes with it.

**Spike (manual, no code kept):**

- Does a second `getUserMedia` stream next to a running recognizer work in
  Chrome, Safari (macOS and iOS) and Firefox, without cutting the recognizer?
  Does it ask the user for the microphone twice?
- Does the `Permissions-Policy` in `next.config.ts` allow the microphone for the
  app's own origin?
- When recognition stalls, which of these happens: `onend` never fires, an error
  fires, results just stop, or the network is down?

**Tests:** unit tests for the log (ring size, flag off records nothing, no text
stored).

**Done when** the logs and spike answers are written into this plan under
[Findings](#findings), and `pnpm typecheck && pnpm lint && pnpm test` pass. If the
second microphone stream breaks recognition in a browser, stop and ask before
Phase 1.

## Phase 1: stall watchdog

| Area | Change |
| --- | --- |
| `src/lib/recording/micLevel.ts` | Opens the second stream, reports "speech present" from the level, and releases the stream on stop. If it can't open, it reports that and recording carries on. |
| `src/lib/recording/stallWatch.ts` | Pure logic: given speech-present and last-result times, decides a stall. The thresholds (how loud, how long) are constants with comments, tuned from Phase 0. |
| `handleLiveTranscribe.ts` | Takes the stall signal, replaces the recognizer as described above, and writes it to the log. |
| `recorder.ts` | Starts and stops the level meter with the recording. |

**Tests:** unit tests with fake timers: speech with no results is a stall;
silence is not; results resetting the clock; back-off after repeated stalls; a
stall while stopping or changing language is ignored; no meter means no
watchdog and no error.

**Done when** those and the full verification pass. The manual Chrome run is in
[Phase 4](#phase-4-finish).

## Phase 2: show the gap, tune Safari

| Area | Change |
| --- | --- |
| `RecordingSession.tsx` | Shows a stall gap the way a sleep gap shows today: where it began and how long. |
| `handleLiveTranscribe.ts` | Safari-specific tuning: restart pause and thresholds, in one place, with a comment saying why. Left for [Phase 4](#phase-4-finish). |

The gap is shown on the recording screen only. It isn't written into the saved
transcript (see [Out of scope](#out-of-scope)).

**Tests:** unit tests for the gap's wording and duration; the component test or
e2e for the notice at 390 px, keyboard and screen reader (announced once, not
repeatedly) if the existing recording stub can fake a stall.

**Done when** those and the full verification pass.

## Phase 3: Chrome on-device fallback

Chrome's server engine stays the default. The on-device engine is a fallback,
because it needs a language pack and is probably less accurate.

| Area | Change |
| --- | --- |
| `src/lib/recording/onDeviceSpeech.ts` | Feature-detects `SpeechRecognition.available()` and `install()`, with `processLocally`. Says "unavailable" where unsupported. |
| `handleLiveTranscribe.ts` | When the browser goes offline, or after 2 `network` errors with no result between them, switches to the on-device recognizer if its pack is installed. Switches back when the browser is online again, on a language change, or if the on-device engine fails. |
| `OfflineSpeechDialog.tsx`, `DashboardScreen.tsx` | Before a new recording starts, offers the language-pack download (a dialog; a bottom sheet on phones). Not asked once installed or declined; the refusal is kept on the device, per language. |
| `RecordingStatus.tsx` | Says when this device is transcribing. |

If only the speech server is unreachable while the browser stays online, no
`online` event fires, so the recording stays on the device until it ends.

**Tests:** unit tests with a fake `SpeechRecognition`: the switch happens only
after repeated network errors, only when available, switches back when online, and
nothing changes where unsupported. A browser test of the offer and the notice at
390 px.

**Done when** those and the full verification pass. The manual run is in
[Phase 4](#phase-4-finish).

## Phase 4: finish

Left over from the earlier phases:

- **Chrome, stall:** block the network mid-sentence; the hung recognizer is
  replaced within the threshold.
- **Chrome, on-device:** download the pack from the offer, then go offline
  mid-recording; transcription carries on, and returns to the server when online.
- **Safari tuning:** restart pause and thresholds, from real Safari lectures. It
  runs with Chrome's values until then. Without Phase 0's log there is nothing to
  tune from, so build the log first or tune by hand.
- The checks under [To verify](#to-verify).

Then:

- **Remove any temporary logging** (`speechLog.ts` and its calls), if it was
  built for the tuning above.
- `docs/agents/recording.md` and the source map in `docs/agents/index.md` match
  the code.
- No privacy page change: no audio is stored or sent, and the level meter reads
  the microphone only on the device. Re-check this if Phase 1 ends up storing
  anything.
- Update this plan's status line.

The plan ends here. After Phase 4, stop.

## Out of scope

- Any model of our own (WASM or otherwise), server transcription, uploading audio.
- Storing audio on the device, Opus or PCM encoding, a local queue.
- Re-transcribing a gap. There is nothing to transcribe it with.
- A gap marker in the saved transcript: it would change what the AI chats read
  and needs its own decision.
- Diarization.
- Fixing the browsers' own recognition quality.

## To verify

- Block the network mid-sentence in Chrome: the stall is noticed, recognition
  resumes, and the screen shows the gap.
- A long silence is not treated as a stall and doesn't restart anything.
- A noisy room with no speech doesn't cause repeated restarts.
- Safari on macOS and iOS: the meter and the recognizer don't cut each other; the
  restart pause works.
- Firefox 160: recognition works and the meter doesn't break it.
- A 60-minute lecture records without the number of restarts growing.
- The microphone indicator shows one use of the microphone, and the user is asked
  for permission once.

## Findings

To fill in after Phase 0.
