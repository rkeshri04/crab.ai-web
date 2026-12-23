import { cn } from "@/lib/utils";

interface ThinkingDotsProps {
  className?: string;
  /** Classes of each dot: its size. */
  dotClassName: string;
}

/** Three dots that rise one after the other while an answer is written. They stand still with reduced motion. */
export function ThinkingDots({ className, dotClassName }: ThinkingDotsProps) {
  return (
    <span aria-hidden data-thinking className={cn("flex items-center", className)}>
      {[0, 150, 300].map((delay) => (
        // Not a class: the animation's own class would set the delay back to 0.
        <span key={delay} style={{ animationDelay: `${delay}ms` }} className={cn("rounded-full bg-current motion-safe:animate-thinking-dot", dotClassName)} />
      ))}
    </span>
  );
}
