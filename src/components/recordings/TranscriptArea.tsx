import { ScrollArea } from "@/components/ui/scroll-area";

interface TranscriptAreaProps {
  transcript: string;
  muted: boolean;
}

export function TranscriptArea({ transcript, muted }: TranscriptAreaProps) {
  return (
    <div className="flex-1 min-h-0 p-4 md:p-8">
      <div className="max-w-4xl mx-auto h-full">
        <div className="bg-card/50 backdrop-blur rounded-xl border border-border h-full p-5 md:p-8">
          <ScrollArea className="h-full">
            {transcript ? (
              <p className="text-lg text-foreground leading-relaxed">{transcript}</p>
            ) : (
              <p className="text-muted-foreground text-center mt-32">{muted ? "Microphone muted" : "Listening..."}</p>
            )}
          </ScrollArea>
        </div>
      </div>
    </div>
  );
}
