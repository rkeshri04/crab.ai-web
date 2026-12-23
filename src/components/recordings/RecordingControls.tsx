import { useEffect, useState, type ReactNode } from "react";
import { Flag, Mic, MicOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Waveform } from "@/components/recordings/Waveform";
import type { LevelFeed } from "@/lib/recording/levelFeed";
import { cn, formatTime } from "@/lib/utils";

/** How long a new mark is confirmed for. */
const CONFIRMATION_MS = 4_000;

const SIDE_BUTTON = "h-14 w-14 rounded-full border border-border shadow-lg [&_svg]:size-5";

interface RecordingControlsProps {
  levels: LevelFeed;
  /** The microphone is being listened to. */
  listening: boolean;
  muted: boolean;
  /** Nothing is being recorded, so there is nothing to mute or mark. */
  disabled: boolean;
  onToggleMute: () => void;
  /** Marks this moment and returns it, in seconds into the recording. */
  onMark: () => number | undefined;
  /** A button after the others, which stay where they are. */
  action?: ReactNode;
}

/** The microphone's wave, centred, between the buttons to mark the moment and to mute. */
export function RecordingControls({ levels, listening, muted, disabled, onToggleMute, onMark, action }: RecordingControlsProps) {
  const Icon = muted ? MicOff : Mic;
  // An object, so that marking the same second again restarts the time it is shown.
  const [marked, setMarked] = useState<{ atSeconds: number } | null>(null);

  useEffect(() => {
    if (!marked) return;
    const timer = setTimeout(() => setMarked(null), CONFIRMATION_MS);
    return () => clearTimeout(timer);
  }, [marked]);

  function mark() {
    const atSeconds = onMark();
    if (atSeconds !== undefined) setMarked({ atSeconds });
  }

  return (
    // Equal side columns keep the wave in the middle of the screen.
    <div className="relative grid grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 pb-6 md:pb-12">
      <Button
        variant="outline"
        size="icon"
        aria-label="Mark this moment"
        title="Mark this moment"
        disabled={disabled}
        onClick={mark}
        className={cn(SIDE_BUTTON, "justify-self-end bg-card")}
      >
        <Flag aria-hidden />
      </Button>
      <div className="col-start-2 rounded-full border border-border bg-card px-8 py-4 shadow-lg">
        <Waveform levels={levels} isActive={listening} />
      </div>
      <div className="flex items-center gap-3 justify-self-start">
        {/* One name, with aria-pressed saying which way it is, as for any toggle. */}
        <Button
          variant={muted ? "destructive" : "outline"}
          size="icon"
          aria-label="Mute microphone"
          aria-pressed={muted}
          title={muted ? "Unmute microphone" : "Mute microphone"}
          disabled={disabled}
          onClick={onToggleMute}
          className={cn(SIDE_BUTTON, !muted && "bg-card")}
        >
          <Icon aria-hidden />
        </Button>
        {action}
      </div>
      {/* In the padding under the buttons, so that nothing moves. Always there, so that it is announced. */}
      <p role="status" className="absolute inset-x-0 bottom-0.5 text-center text-sm text-muted-foreground md:bottom-3">
        {marked && `Marked at ${formatTime(marked.atSeconds)}`}
      </p>
    </div>
  );
}
