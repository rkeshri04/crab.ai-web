# Plan: recording while the iPhone app is in the background

Status: Phases 2 and 3 are built and work on the iPhone, tried by hand on 23 December 2026.
Uses nextshell 0.5.0. What is left is unchecked below.

Goal: a lecture recorded in the iOS app is transcribed whole, also with the phone
locked. In a browser, and on phones or in languages the plugin doesn't support,
recording works as it does today.

The plugins have their own docs in the nextshell repository, `docs/speech.md` and
`docs/live-activity.md`. This plan covers only Crab.ai.

## Phase 1: recover after the background

What is said while the page is hidden is still lost on an iPhone, but recording
goes on by itself afterwards and shows what is missing.

- [x] Safari's refusal of a page that isn't on screen doesn't count as a blocked microphone
- [x] Listening starts again when the page is shown, however short the time away
- [x] The time away is shown as a gap
- [ ] Try it on the iPhone, in the app and in Safari: 10 seconds, 1 minute and 5 minutes away

## Phase 2: use the speech plugin

- [x] nextshell 0.5.0 with both plugins in the app
- [x] One interface, `Transcriber`, with `handleLiveTranscribe` as the first version
- [x] The plugin as the second, chosen when it is there and supports the language, with an offer to download it
- [x] A sleeping page isn't restarted or reported as a gap while the plugin records
- [x] Waiting text is added in order and once, then uploaded as usual
- [x] A page that iOS ended rejoins the recording. Text left by a closed app goes to recovery
- [x] Marks, "catch me up", muting, changing language and Stop & Save go through the same recorder
- [x] The privacy page says what stays on the phone
- [x] Unit tests of the transcriber with a fake plugin
- [ ] Unit tests of `waitingText.ts` and `recordingActivity.ts`, and a browser test with the test playing the app
- [x] Tried on the iPhone: recording while locked, unmuting while locked, and the whole text there once and in order
- [ ] Try a full lecture mostly locked, a phone call and AirPods

Decided: no heartbeat while the page sleeps, and no change to the database. Another device can
then offer to take the recording over after 2 minutes. `RESUME_INDEX_GAP` is 10,000 so that nothing is overwritten.

## Phase 3: Lock Screen and Dynamic Island

- [x] Title, timer and whether it is muted
- [x] Mute and Unmute, any number of times without the page. The microphone stays open, so the orange dot does too
- [x] Stop & save in the island opens the app on the stop dialog, and doesn't stop by itself
- [x] Tried on the iPhone: Mute and Unmute from the Lock Screen, and Stop & save from the island

Done when a real lecture recorded mostly with the phone locked is saved whole.
