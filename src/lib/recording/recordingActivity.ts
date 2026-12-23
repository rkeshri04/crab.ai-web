// What a recording shows on the iPhone's Lock Screen and in the Dynamic Island.
// The page is asleep by then: the app mutes by itself, and Stop & save only opens
// the recording, where the user confirms.

import type { ButtonAction, LiveActivityContent, LiveActivityPlugin, LiveActivityViews, Piece } from "@nextshell/live-activity/web";
import type { PluginHandle } from "@nextshell/web";

const KEY = "crab-recording-activity";
/** iOS allows about 4 KB for both views together, and the title is in them four times. */
const MAX_TITLE_BYTES = 48;
const RED = "#ef4444";

type View = "live" | "muted";

/** One look for both buttons, as iOS draws a link and a button differently. */
const label = (text: string, background: "#ef4444" | "#3f3f46"): Piece => ({
  text,
  weight: "semibold",
  color: "white",
  padding: { x: 14, y: 8 },
  background,
  radius: 17,
});

function describe(view: View, title: string, startMs: number): LiveActivityContent {
  const muted = view === "muted";
  const color = muted ? "gray" : RED;
  const icon = { symbol: muted ? "mic.slash.fill" : "mic.fill", color } as const;
  const timer = { timer: { from: startMs }, color } as const;
  const id = muted ? "unmute" : "mute";
  const mute: Piece = { button: label(muted ? "Unmute" : "Mute", "#3f3f46"), id, look: "plain" };
  const heading = { text: title, weight: "semibold", lines: 1 } as const;
  const action: ButtonAction = {
    call: { plugin: "speech", method: "setMuted", args: { isMuted: !muted, keepMicrophone: true } },
    view: muted ? "live" : "muted",
  };
  return {
    lockScreen: {
      row: [icon, { column: [heading, { text: muted ? "Muted" : "Recording", color: "secondary" }] }, { spacer: true }, timer, mute],
    },
    compactLeading: icon,
    compactTrailing: timer,
    expanded: {
      leading: { ...icon, padding: 6 },
      center: heading,
      trailing: { ...timer, padding: 6 },
      bottom: { row: [mute, { button: label("Stop & save", RED), id: "stop", look: "plain", opens: "/recording" }] },
    },
    actions: { [id]: action },
  };
}

/** Shortens a title to what fits, as counted by iOS: quotes and non-Latin letters take more. */
function shorten(title: string): string {
  const size = (text: string) => new TextEncoder().encode(JSON.stringify(JSON.stringify(text))).length;
  const letters = Array.from(title);
  if (size(title) <= MAX_TITLE_BYTES) return title;
  while (letters.length > 0 && size(`${letters.join("")}…`) > MAX_TITLE_BYTES) letters.pop();
  return `${letters.join("").trimEnd()}…`;
}

/** Describe the recording muted and not, so the app can switch between them. */
export function describeRecording(view: View, title: string, startMs: number): LiveActivityViews {
  const short = shorten(title);
  return { view, views: { live: describe("live", short, startMs), muted: describe("muted", short, startMs) } };
}

interface Shown {
  id: string;
  recordingId: string;
}

function readShown(): Shown | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null") as Shown | null;
  } catch {
    return null;
  }
}

function writeShown(shown: Shown | null) {
  try {
    if (shown) localStorage.setItem(KEY, JSON.stringify(shown));
    else localStorage.removeItem(KEY);
  } catch (error) {
    console.warn("Couldn't remember the Live Activity.", error);
  }
}

export interface RecordingActivity {
  show(muted: boolean): void;
  end(): void;
}

/** Shows a recording until `end()`. Recording never depends on it: the user may have turned Live Activities off. */
export function createRecordingActivity(options: {
  plugin: PluginHandle<LiveActivityPlugin>;
  recordingId: string;
  title: string;
  startMs: number;
  /** Mute or Unmute was tapped, which the app has done already. */
  onMutePressed: () => void;
  onStopPressed: () => void;
}): RecordingActivity {
  const { plugin, recordingId, title, startMs, onMutePressed, onStopPressed } = options;
  let id: string | null = null;
  let ended = false;
  let work: Promise<void> = Promise.resolve();
  const next = (task: () => Promise<void>) => {
    work = work.then(task).catch((error: unknown) => console.warn("Couldn't change the Live Activity.", error));
  };

  const unsubscribe = plugin.on("press", async ({ activity, button: pressed }) => {
    await work; // it may still be finding the activity of the page before
    if (activity !== id) throw new Error("This Live Activity belongs to another recording.");
    if (pressed === "stop") onStopPressed();
    else onMutePressed();
  });

  return {
    show(muted) {
      next(async () => {
        if (ended) return;
        const content = describeRecording(muted ? "muted" : "live", title, startMs);
        if (!id) {
          const shown = readShown();
          const { ids } = await plugin.call("getActive");
          if (shown && ids.includes(shown.id)) {
            if (shown.recordingId === recordingId) id = shown.id;
            else await plugin.call("end", { id: shown.id });
          }
        }
        if (id) return plugin.call("update", { id, content });
        id = (await plugin.call("start", { content, path: "/recording" })).id;
        writeShown({ id, recordingId });
      });
    },
    end() {
      ended = true;
      unsubscribe();
      next(async () => {
        if (!id) return;
        writeShown(null);
        await plugin.call("end", { id });
      });
    },
  };
}

/** Takes away what a closed app has left on the Lock Screen, if `isRecording` says nothing is running. */
export async function endLeftoverActivity(plugin: PluginHandle<LiveActivityPlugin>, isRecording: () => Promise<boolean>): Promise<void> {
  // Read first, so a recording that starts meanwhile keeps its own.
  const shown = readShown();
  if (!shown || (await isRecording())) return;
  await plugin.call("end", { id: shown.id });
  if (readShown()?.id === shown.id) writeShown(null);
}
