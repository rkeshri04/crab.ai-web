import { useState } from "react";
import { Mic } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn, LANGUAGES } from "@/lib/utils";

interface NewRecordingModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStart: (title: string, language: string, folderId?: string | null) => void;
  selectedFolderId?: string | null;
}

export function NewRecordingModal({
  open,
  onOpenChange,
  onStart,
  selectedFolderId,
}: NewRecordingModalProps) {
  const [title, setTitle] = useState("");
  const [language, setLanguage] = useState("en");

  const handleStart = () => {
    if (title.trim()) {
      onStart(title, language, selectedFolderId ?? null);
      setTitle("");
      setLanguage("en");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
              <Mic className="w-5 h-5 text-primary" />
            </div>
            <DialogTitle className="text-xl">New Recording</DialogTitle>
          </div>
          <DialogDescription>
            Start a new speech-to-text transcription session.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 py-4">
          <div className="space-y-2">
            <Label htmlFor="title">Recording Title</Label>
            <Input
              id="title"
              placeholder="e.g., Q3 Marketing Review"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="bg-foreground/5 border-border"
            />
          </div>

          <div className="space-y-2">
            <Label>Spoken Language</Label>
            <p className="text-xs text-muted-foreground">
              Select the language being spoken for better accuracy.
            </p>
            <div className="flex flex-wrap gap-2 mt-3">
              {LANGUAGES.map((lang) => (
                <button
                  key={lang.code}
                  onClick={() => setLanguage(lang.code)}
                  className={cn(
                    "px-4 py-2 rounded-lg border text-sm font-medium transition-all",
                    language === lang.code
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-background text-foreground hover:border-primary/50"
                  )}
                >
                  {lang.label}
                  {language === lang.code && " ✓"}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex gap-3 pt-4">
          <Button
            variant="outline"
            className="flex-1"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            className="flex-1"
            onClick={handleStart}
            disabled={!title.trim()}
          >
            <Mic className="w-4 h-4 mr-2" />
            Start Transcribing
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
