import { Mic, MicOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Waveform } from "@/components/recordings/Waveform";
import type { LevelFeed } from "@/lib/recording/levelFeed";
import { cn } from "@/lib/utils";

interface RecordingControlsProps {
  levels: LevelFeed;
  /** The microphone is being listened to. */
  listening: boolean;
  muted: boolean;
  /** Nothing is being recorded, so there is nothing to mute. */
  disabled: boolean;
  onToggleMute: () => void;
}

/** The microphone's wave, centred, with the mute button beside it. */
export function RecordingControls({ levels, listening, muted, disabled, onToggleMute }: RecordingControlsProps) {
  const Icon = muted ? MicOff : Mic;

  return (
    // Equal side columns keep the wave in the middle of the screen.
    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 pb-6 md:pb-12">
      <div className="col-start-2 rounded-full border border-border bg-card px-8 py-4 shadow-lg">
        <Waveform levels={levels} isActive={listening} />
      </div>
      {/* One name, with aria-pressed saying which way it is, as for any toggle. */}
      <Button
        variant={muted ? "destructive" : "outline"}
        size="icon"
        aria-label="Mute microphone"
        aria-pressed={muted}
        title={muted ? "Unmute microphone" : "Mute microphone"}
        disabled={disabled}
        onClick={onToggleMute}
        className={cn("h-14 w-14 justify-self-start rounded-full border border-border shadow-lg [&_svg]:size-5", !muted && "bg-card")}
      >
        <Icon aria-hidden />
      </Button>
    </div>
  );
}
