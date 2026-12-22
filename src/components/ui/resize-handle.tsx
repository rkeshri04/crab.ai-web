import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { clampWidth, type WidthLimits } from "@/lib/layout-preference";
import { cn } from "@/lib/utils";

const KEY_STEP = 16;

interface ResizeHandleProps extends WidthLimits {
  /** What is resized, for screen readers. */
  label: string;
  /** The width shown now. */
  value: number;
  /** Which way the edge moves to widen what it belongs to. */
  grows: "left" | "right";
  /** A width being dragged through: show it without keeping it. */
  onResize: (width: number) => void;
  /** A width that was chosen. */
  onCommit: (width: number) => void;
  /** A drag ended where it began, so nothing was chosen. */
  onCancel: () => void;
  disabled?: boolean;
  controls?: string;
  /** Places the handle over the edge. */
  className?: string;
}

/**
 * The edge of a panel, dragged or moved with the arrow keys to resize it. While
 * it is dragged only this renders again.
 */
export function ResizeHandle({ label, value, min, max, grows, onResize, onCommit, onCancel, disabled, controls, className }: ResizeHandleProps) {
  const drag = useRef<{ x: number; from: number; width: number } | null>(null);
  const [dragged, setDragged] = useState<number | null>(null);
  const towards = grows === "right" ? 1 : -1;

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled || event.button !== 0) return;
    // Otherwise the drag selects the text it passes over.
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, from: value, width: value };
    setDragged(value);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const width = clampWidth(drag.current.from + (event.clientX - drag.current.x) * towards, { min, max });
    drag.current.width = width;
    setDragged(width);
    onResize(width);
  };

  // Also how a drag the system cancels ends.
  const onDragEnd = () => {
    if (!drag.current) return;
    const { from, width } = drag.current;
    drag.current = null;
    setDragged(null);
    if (width === from) onCancel();
    else onCommit(width);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const move = { ArrowLeft: -KEY_STEP, ArrowRight: KEY_STEP }[event.key];
    const to = move !== undefined ? value + move * towards : event.key === "Home" ? min : event.key === "End" ? max : undefined;
    if (disabled || to === undefined) return;
    event.preventDefault();
    const width = clampWidth(to, { min, max });
    if (width !== value) onCommit(width);
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-controls={controls}
      aria-valuenow={dragged ?? value}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-disabled={disabled || undefined}
      tabIndex={disabled ? -1 : 0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onLostPointerCapture={onDragEnd}
      onKeyDown={onKeyDown}
      // Much wider than the line that is seen, for a finger. A touch here never scrolls.
      className={cn(
        "group w-4 touch-none select-none justify-center outline-none",
        !disabled && "cursor-col-resize",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "h-full w-0.5 transition-colors group-focus-visible:bg-ring",
          !disabled && "group-hover:bg-primary/40",
          dragged !== null && "bg-primary/60",
        )}
      />
    </div>
  );
}
