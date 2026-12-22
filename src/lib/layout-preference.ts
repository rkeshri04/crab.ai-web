/**
 * How this browser last laid the app out. It is kept in a cookie so that the
 * server can render it, and holds nothing about the user.
 */
export interface LayoutPreference {
  /** Whether the AI panel of a recording is open. */
  panelOpen: boolean;
  /** The width chosen for it; a small window shows less without changing this. */
  panelWidth: number;
  /** The main sidebar's width when it is open. */
  sidebarWidth: number;
  /** Whether the main sidebar is only a strip of icons. */
  sidebarCollapsed: boolean;
}

export const LAYOUT_COOKIE = "crabai_layout";

export const DEFAULT_LAYOUT: LayoutPreference = { panelOpen: false, panelWidth: 380, sidebarWidth: 288, sidebarCollapsed: false };

export const SIDEBAR_LIMITS: WidthLimits = { min: 220, max: 400 };

const PANEL_MIN = 320;
/** What the transcript's side of a recording's page keeps, however wide the panel is made. */
const TRANSCRIPT_MIN = 400;
/** Wider than any screen: a stored width beyond this was not chosen by dragging. */
const PANEL_STORED_MAX = 10_000;

export interface WidthLimits {
  min: number;
  max: number;
}

/** The widths the panel can have in a page area of this width. */
export const panelLimits = (areaWidth: number): WidthLimits => ({
  min: PANEL_MIN,
  max: Math.max(PANEL_MIN, Math.floor(areaWidth) - TRANSCRIPT_MIN),
});

export const clampWidth = (width: number, { min, max }: WidthLimits) => Math.round(Math.min(Math.max(width, min), max));

/**
 * The same limit as `panelLimits` for CSS, so that the server's HTML fits before
 * anything has been measured. `100cqw` is the page area.
 */
export const PANEL_CSS_WIDTH = `min(var(--panel-width), calc(100cqw - ${TRANSCRIPT_MIN}px))`;

/** A stored width, if it is one that could have been chosen. */
function storedWidth(value: string | null, { min, max }: WidthLimits, fallback: number) {
  const width = Number(value);
  return Number.isInteger(width) && width >= min && width <= max ? width : fallback;
}

/** The cookie's value, read. Whatever is missing or makes no sense is the default. */
export function parseLayout(value: string | undefined): LayoutPreference {
  const stored = new URLSearchParams(value);
  return {
    panelOpen: stored.get("panelOpen") === "1",
    panelWidth: storedWidth(stored.get("panelWidth"), { min: PANEL_MIN, max: PANEL_STORED_MAX }, DEFAULT_LAYOUT.panelWidth),
    sidebarWidth: storedWidth(stored.get("sidebarWidth"), SIDEBAR_LIMITS, DEFAULT_LAYOUT.sidebarWidth),
    sidebarCollapsed: stored.get("sidebarCollapsed") === "1",
  };
}

export const serializeLayout = ({ panelOpen, panelWidth, sidebarWidth, sidebarCollapsed }: LayoutPreference) =>
  new URLSearchParams({
    panelOpen: panelOpen ? "1" : "0",
    panelWidth: String(panelWidth),
    sidebarWidth: String(sidebarWidth),
    sidebarCollapsed: sidebarCollapsed ? "1" : "0",
  }).toString();

/** A `document.cookie` assignment that keeps the layout for a year. */
export const layoutCookie = (layout: LayoutPreference) =>
  `${LAYOUT_COOKIE}=${serializeLayout(layout)}; Path=/; Max-Age=31536000; SameSite=Lax`;
