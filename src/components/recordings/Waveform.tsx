import { cn } from "@/lib/utils";

interface WaveformProps {
  isActive?: boolean;
  className?: string;
}

/** Random bar heights and speeds on every render are intended: it's the "live" look. */
function barStyle(i: number, isActive: boolean) {
  return {
    height: isActive ? `${Math.random() * 100}%` : "20%",
    animationDelay: `${i * 0.05}s`,
    animationDuration: `${0.3 + Math.random() * 0.3}s`,
  };
}

export function Waveform({ isActive = true, className }: WaveformProps) {
  const bars = 15;
  
  return (
    <div className={cn("flex items-center justify-center gap-1 h-12", className)}>
      {Array.from({ length: bars }).map((_, i) => (
        <div
          key={i}
          className={cn(
            "w-1 bg-primary rounded-full transition-all",
            isActive && "animate-waveform"
          )}
          style={barStyle(i, isActive)}
        />
      ))}
    </div>
  );
}
