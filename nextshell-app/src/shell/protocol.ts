/** Bump only for changes that older apps or sites can't safely ignore. */
export const PROTOCOL_VERSION = 1;

/** Appended to the webview's user agent, so pages can detect the shell before first paint. */
export const USER_AGENT_TOKEN = "NextShell";

export type HeaderAction = {
  label: string;
  /** SF Symbol name. iOS only. Android shows the label. */
  icon?: string;
};

const HAPTIC_STYLES = [
  "selection",
  "light",
  "medium",
  "heavy",
  "success",
  "warning",
  "error",
] as const;
export type HapticStyle = (typeof HAPTIC_STYLES)[number];

export type WebToNative =
  /** The page has hydrated and can receive messages. */
  | { type: "ready"; protocol: number }
  /** A link to another page was followed. The app decides how to open it. */
  | { type: "navigate"; path: string; title?: string }
  /** A finger landed on a link, so the app can get the page ready. */
  | { type: "prefetch"; path: string }
  /** The page asked for with `open`, or the position asked for with `scroll`, is showing. */
  | { type: "opened" }
  /** The page has scrolled and come to rest, so the app can return here if it reloads the page. */
  | { type: "scroll"; y: number }
  /** `router.back()` was called. The app decides what to go back to. */
  | { type: "back" }
  /** What the page's native header shows. Without a title, it shows the link's or the tab's. */
  | { type: "header"; title?: string; actions: HeaderAction[] }
  /** Something changed that other open pages may show. The app passes it on to them. */
  | { type: "broadcast"; name: string; data?: unknown }
  | { type: "haptic"; style: HapticStyle };

export type NativeToWeb =
  /** Show another page in place of this one, with the page's own Next.js router. */
  | { type: "open"; path: string }
  /** Get another page ready to open. */
  | { type: "prefetch"; path: string }
  /** Go back to where the page was before the app reloaded it. */
  | { type: "scroll"; y: number }
  /** A header action was tapped. */
  | { type: "action"; label: string }
  /** Another page called `broadcast()`. */
  | { type: "broadcast"; name: string; data?: unknown };

type Check = (value: unknown) => boolean;

const string: Check = (v) => typeof v === "string";
const number: Check = (v) => typeof v === "number" && Number.isFinite(v);
const anything: Check = () => true;
const hapticStyle: Check = (v) => HAPTIC_STYLES.includes(v as HapticStyle);
const optionalString: Check = (v) => v === undefined || string(v);
/** A same-site path. `//host` and `/\host` are rejected because browsers read them as other origins. */
const path: Check = (v) => typeof v === "string" && /^\/(?![/\\])/.test(v);
const headerActions: Check = (v) =>
  Array.isArray(v) && v.every((action) => string(action?.label) && optionalString(action.icon));

type Schema<M extends { type: string }> = {
  [T in M["type"]]: Record<Exclude<keyof Extract<M, { type: T }>, "type">, Check>;
};

const webToNative: Schema<WebToNative> = {
  ready: { protocol: number },
  navigate: { path, title: optionalString },
  prefetch: { path },
  opened: {},
  scroll: { y: number },
  back: {},
  header: { title: optionalString, actions: headerActions },
  broadcast: { name: string, data: anything },
  haptic: { style: hapticStyle },
};

const nativeToWeb: Schema<NativeToWeb> = {
  open: { path },
  prefetch: { path },
  scroll: { y: number },
  action: { label: string },
  broadcast: { name: string, data: anything },
};

function parse(schema: Record<string, Record<string, Check>>, input: unknown) {
  let value = input;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (typeof value !== "object" || value === null) return null;
  const message = value as Record<string, unknown>;
  if (typeof message.type !== "string" || !Object.hasOwn(schema, message.type)) return null;
  const fields = Object.entries(schema[message.type] ?? {});
  return fields.every(([key, check]) => check(message[key])) ? message : null;
}

/** Returns null for anything malformed or unknown, so newer peers don't break older ones. */
export const parseWebToNative = (input: unknown) => parse(webToNative, input) as WebToNative | null;
export const parseNativeToWeb = (input: unknown) => parse(nativeToWeb, input) as NativeToWeb | null;

/** The DOM event that carries native messages into the page. */
export const NATIVE_EVENT = "nextshell:message";

/** Builds the script that delivers a message. All data passes through JSON, never raw strings. */
export function toInjectedScript(message: NativeToWeb): string {
  const json = JSON.stringify(message)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
  return `window.dispatchEvent(new CustomEvent("${NATIVE_EVENT}",{detail:${json}}));true;`;
}
