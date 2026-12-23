# Plan: recording while the iPhone app is in the background

Status: Phase 1 is built, not yet tried on an iPhone. Phase 2 waits for the speech
plugin of [nextshell](https://github.com/rkeshri04/nextshell).

Goal: a lecture recorded in the iOS app is transcribed whole, also with the phone
locked. In a browser, and on phones or in languages the plugin doesn't support,
recording works as it does today.

The plugin has its own plan, `docs/plans/plugins-and-speech.md` in the nextshell
repository. This one covers only Crab.ai.

## Phase 1: recover after the background

What is said while the page is hidden is still lost on an iPhone, but recording
goes on by itself afterwards and shows what is missing.

- [x] Safari's refusal of a page that isn't on screen doesn't count as a blocked microphone
- [x] Listening starts again when the page is shown, however short the time away
- [x] The time away is shown as a gap
- [ ] Try it on the iPhone, in the app and in Safari: 10 seconds, 1 minute and 5 minutes away

## Phase 2: use the speech plugin

- [ ] One interface for "something that transcribes", with today's `handleLiveTranscribe` as the first version
- [ ] The plugin as the second, chosen when it is there and supports the language
- [ ] `sleepWatch.ts` and `stallWatch.ts` mustn't restart listening or report a gap while the plugin kept recording
- [ ] The heartbeat goes on while the page is asleep, or another device could offer to recover the recording
- [ ] When the page is shown, waiting text is added in order and once, then uploaded as usual
- [ ] Marks, "catch me up", muting, changing language and Stop & Save work with both
- [ ] The privacy page says what stays on the phone, checked against the engine's real settings
- [ ] Unit tests with a fake plugin; the browser tests stay as they are

Done when a real lecture recorded mostly with the phone locked is saved whole.
