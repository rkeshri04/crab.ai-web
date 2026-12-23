/** Where the transcript box goes, in the window's pixels. */

const MAX_WIDTH = 448;
const MAX_HEIGHT = 384;
/** Less than this can't be read, so the box covers its citation instead. */
const MIN_HEIGHT = 160;
/** Between the box and its citation. */
const GAP = 6;
/** Between the box and the window's edges. */
const MARGIN = 8;

export interface PeekPosition {
  left: number;
  width: number;
  maxHeight: number;
  /** The edge next to the citation is the one that is set, so the box grows away from it. */
  top: number | null;
  bottom: number | null;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

/** Places the box under its citation, or above it when only there is more room, always inside the window. */
export function placePeek(
  citation: { left: number; top: number; bottom: number },
  viewport: { width: number; height: number },
): PeekPosition {
  const width = Math.min(MAX_WIDTH, viewport.width - 2 * MARGIN);
  const left = clamp(citation.left, MARGIN, viewport.width - MARGIN - width);

  // A citation scrolled out of view leaves the box at the edge it went past.
  const top = clamp(citation.top, MARGIN, viewport.height - MARGIN);
  const bottom = clamp(citation.bottom, MARGIN, viewport.height - MARGIN);
  const above = top - GAP - MARGIN;
  const below = viewport.height - bottom - GAP - MARGIN;
  const under = below >= MAX_HEIGHT || below >= above;

  const maxHeight = Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, under ? below : above), viewport.height - 2 * MARGIN);
  const offset = Math.min((under ? bottom : viewport.height - top) + GAP, viewport.height - MARGIN - maxHeight);
  return { left, width, maxHeight, top: under ? offset : null, bottom: under ? null : offset };
}
