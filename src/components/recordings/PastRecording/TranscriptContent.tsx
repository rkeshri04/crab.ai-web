interface TranscriptContentProps {
  transcript: string;
  loading: boolean;
}

export function TranscriptContent({ transcript, loading }: TranscriptContentProps) {
  return (
    <div className="p-6 max-h-[calc(80vh-2px)] overflow-y-auto flex-1">
      <p className="text-foreground leading-relaxed text-lg whitespace-pre-line">
        {loading ? "Loading transcript..." : transcript}
      </p>
    </div>
  );
}
