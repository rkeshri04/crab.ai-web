import { useEffect, useRef } from "react";
import { barHeight, MIN_BAR, type LevelFeed } from "@/lib/recording/levelFeed";
import { cn } from "@/lib/utils";

const BARS = 15;

interface WaveformProps {
  /** The microphone's loudness. */
  levels: LevelFeed;
  /** False lays the wave flat. */
  isActive?: boolean;
  className?: string;
}

/** The last moments of the microphone's loudness, the newest on the right. */
export function Waveform({ levels, isActive = true, className }: WaveformProps) {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const bars = Array.from(container.current!.children) as HTMLElement[];
    const heights = bars.map(() => MIN_BAR);
    const draw = () => bars.forEach((bar, i) => (bar.style.height = `${heights[i]}%`));
    draw();
    if (!isActive) return;
    return levels.subscribe((level) => {
      heights.shift();
      heights.push(barHeight(level));
      draw();
    });
  }, [levels, isActive]);

  return (
    <div ref={container} aria-hidden data-testid="waveform" className={cn("flex items-center justify-center gap-1 h-12", className)}>
      {Array.from({ length: BARS }, (_, i) => (
        <div
          key={i}
          className={cn("w-1 rounded-full transition-[height] duration-75", isActive ? "bg-primary" : "bg-muted-foreground/40")}
          style={{ height: `${MIN_BAR}%` }}
        />
      ))}
    </div>
  );
}
