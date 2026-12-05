# Plan: reliable recording

Status: **implemented**, all five items of the suggested order; see
[Recording lifecycle](../architecture.md#recording-lifecycle) and
[Recovery](../architecture.md#recovery). The wake lock, and speech recognition's
last words and errors, still need checking in a real browser (see
[To verify](#to-verify)).

Two goals:

1. A lecture's transcript isn't lost if the tab closes, reloads or crashes, or
   something else goes wrong mid-recording.
2. The computer doesn't fall asleep while a recording is running.

See [architecture.md](../architecture.md) for how recording works today. The
sections below up to Part 1 describe the starting point.

## Behaviour before this plan

| When | Browser | Supabase |
| --- | --- | --- |
| Recording starts | Title and language go into IndexedDB | A `recordings` row with `status = 'recording'` |
| Every 30 s | New final text is added to IndexedDB | Nothing |
| Stop & Save | Flushes, then reads all chunks back | `finalize_recording` writes the chunks and sets `ready` |
| Save succeeds | Local chunks are deleted | Complete |

Transcript text reaches Supabase only after Stop & Save.

## Problems

### Tab closed, reloaded or crashed

- Up to about 30 s of speech exists only in memory and is lost. There's no
  `beforeunload` warning and no flush on `pagehide` or `visibilitychange`.
- Earlier text stays in IndexedDB, but nothing reads it again. On reload the
  in-memory live session (`src/lib/live-session.ts`) is gone and `/recording`
  redirects to `/`.
- Local chunks are keyed by a `local-<uuid>` id. The Supabase recording id is
  never stored with them, so they can't be reliably matched to their row.
- The row stays in `recording` with no chunks. Nothing resumes or cleans it up.

### Other ways text can be lost

- **Browser Back:** the unmount flushes to IndexedDB but doesn't save to the
  server. Going Forward would likely start a new local session for the same
  row, leaving the earlier chunks behind.
- **Last words on Stop:** `stop()` flushes before stopping the recognizer and
  doesn't wait for its last result, so the final phrase can be dropped.
- **IndexedDB write failure:** only a console warning. Stop & Save reads only
  from IndexedDB, so it can save a partial transcript and report success.
- **Failed save:** the button re-enables, but the error only goes to the
  console.
- **Recognition errors** (mic blocked, network): only logged. The recognizer
  keeps restarting while the screen still looks like it's recording.

### Sleep

Nothing stops the computer from sleeping mid-lecture.

## Part 1: sync chunks during the recording

IndexedDB becomes a retry queue, and Supabase receives text throughout the
session.

1. **Link local data to the server row.** Store the Supabase recording id with
   each local chunk. Assign a fixed `chunk_index` when the chunk is created
   (today it's assigned at save time). Record real start and end times for
   every chunk (today only the first has a start time; the rest are estimated
   as `index * 30`).
2. **Upload after each flush.** Add an append action that upserts on
   `(recording_id, chunk_index)` and leaves the row in `recording`. Mark
   uploaded chunks `synced` (the status exists but is unused). Retry failed
   uploads later.
3. **Keep `finalize_recording` for the end.** Send whatever is still unsynced,
   mark the row `ready` and build the filtered transcript. Clear local data
   only after this succeeds.
4. **Recover on next load.** Upload leftover chunks, then offer to resume or
   finish any row stuck in `recording`. A recording that's still live in
   another tab or device must not be finished by mistake, for example by
   tracking a last-activity time.
5. **Shrink the loss window.** Flush every 5–10 s or on each final result,
   flush when the page is hidden, and warn before closing or navigating away.

Steps 1–3 protect everything already uploaded, even if the device dies. Step 4
handles what's left on the device, and step 5 reduces what never gets saved.

## Part 2: keep the computer awake while recording

Use the browser's
[Screen Wake Lock API](https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API):

- Request `navigator.wakeLock.request("screen")` when recording starts.
- The browser releases the lock when the page is hidden (tab switched, window
  minimised). Request it again on `visibilitychange` when the page is visible
  and the recording is still running.
- Release it on Stop & Save and when the recording screen unmounts.
- If the API is missing or the request fails (for example, low battery), keep
  recording and tell the user to keep the computer awake themselves.
- Show whether the screen is being kept awake.
- The current `Permissions-Policy` in `next.config.ts` doesn't restrict
  `screen-wake-lock`, whose default already allows the app's own origin.

### Limits

A web page can't:

- keep the lock while the tab is hidden;
- stop sleep from closing the lid, choosing Sleep, or a critically low battery.

So the recording screen should ask the user to keep the tab visible and the lid
open, and Part 1 is still needed for when sleep happens anyway. After waking,
check that speech recognition is still running, restart it if not, and show the
user if there was a gap.

Keeping the machine awake with the tab hidden would need something outside the
web page, such as a desktop app or browser extension. That's out of scope here.

## Suggested order

1. Chunk linking, upload and finalize (Part 1, steps 1–3).
2. Shorter flush interval, page-hidden flush and close warning (step 5).
3. Recovery of unfinished recordings (step 4).
4. The other loss paths: last words on Stop, and visible errors for failed
   saves, IndexedDB writes and speech recognition.
5. Wake lock (Part 2): small and independent.

## To verify

- Kill the tab mid-recording: uploaded text is in Supabase, and leftover local
  text is recovered on next load.
- Record offline, then reconnect: queued chunks upload once, with no
  duplicates.
- Stop right after speaking: the last phrase is saved.
- Block the microphone, or go offline, mid-recording: the screen says so, and
  recording picks up again once fixed.
- Leave the Mac idle past its sleep timeout while recording with the tab
  visible: it stays awake.
- Switch tabs and back: the wake lock is acquired again.
