"use client";

import { FileText, Mic, Plus, Square } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Dev-only page that renders every design token, font style and UI component
 * the app uses, at /design-system. tests/e2e/design.spec.ts compares it against a
 * screenshot baseline, which catches token, font or component drift.
 */

const tokens = [
  "background", "foreground", "card", "primary", "secondary", "muted", "muted-foreground",
  "accent", "destructive", "success", "border", "sidebar", "sidebar-accent", "recording-red",
] as const;

const swatch: Record<(typeof tokens)[number], string> = {
  background: "bg-background", foreground: "bg-foreground", card: "bg-card", primary: "bg-primary",
  secondary: "bg-secondary", muted: "bg-muted", "muted-foreground": "bg-muted-foreground",
  accent: "bg-accent", destructive: "bg-destructive", success: "bg-success", border: "bg-border",
  sidebar: "bg-sidebar", "sidebar-accent": "bg-sidebar-accent", "recording-red": "bg-recording-red",
};

const buttonVariants = ["default", "secondary", "outline", "ghost", "link", "destructive", "recording", "sidebar", "sidebarActive"] as const;
const buttonSizes = ["sm", "default", "lg", "xl", "icon"] as const;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold text-foreground">{title}</h2>
      {children}
    </section>
  );
}

export function DesignSystemShowcase() {
  return (
    <div className="min-h-screen bg-background p-8">
      <div className="max-w-5xl mx-auto space-y-10">
        <header>
          <h1 className="text-3xl font-bold text-foreground mb-2">Design system</h1>
          <p className="text-muted-foreground">Tokens, type and components used by Crab.ai.</p>
        </header>

        <Section title="Color tokens">
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
            {tokens.map((t) => (
              <div key={t} className="space-y-1">
                <div className={`h-12 rounded-lg border border-border ${swatch[t]}`} />
                <p className="text-xs text-muted-foreground font-mono">{t}</p>
              </div>
            ))}
          </div>
        </Section>

        <Section title="Typography">
          <div className="space-y-2">
            <p className="text-7xl font-bold text-primary">Crab.ai</p>
            <p className="text-3xl font-bold text-foreground">Good morning, Alice</p>
            <p className="text-2xl md:text-3xl text-muted-foreground leading-relaxed">
              a single AI workflow for lecture transcription, note-taking, &amp; study sessions.
            </p>
            <p className="text-xl font-semibold text-foreground">AI Assistant</p>
            <p className="text-lg text-foreground leading-relaxed">Welcome to introduction to biology.</p>
            <p className="text-sm text-muted-foreground">Ask about this transcript or use quick actions below.</p>
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Recordings</p>
            <p className="text-sm font-mono text-muted-foreground">01/12/2026 · 12:34</p>
            <p className="text-base italic font-light">Light italic</p>
            <p className="text-base font-medium">Medium</p>
            <p className="text-base font-black">Black</p>
          </div>
        </Section>

        <Section title="Buttons">
          <div className="space-y-3">
            {buttonVariants.map((v) => (
              <div key={v} className="flex flex-wrap items-center gap-3">
                <span className="w-28 text-xs font-mono text-muted-foreground">{v}</span>
                {buttonSizes.map((s) =>
                  s === "icon" ? (
                    <Button key={s} variant={v} size={s} aria-label={`${v} icon`}>
                      <Plus />
                    </Button>
                  ) : (
                    <Button key={s} variant={v} size={s}>
                      <Mic className="w-4 h-4 mr-2" />
                      {s}
                    </Button>
                  ),
                )}
                <Button variant={v} disabled>
                  Disabled
                </Button>
                <Button variant={v} busy busyLabel="Working…">
                  Work
                </Button>
              </div>
            ))}
          </div>
        </Section>

        <Section title="Badges, avatar, separator, skeleton">
          <div className="flex flex-wrap items-center gap-4">
            <Badge>Default</Badge>
            <Badge variant="secondary">Secondary</Badge>
            <Badge variant="outline">English</Badge>
            <Badge variant="destructive" className="gap-2">
              <span className="w-2 h-2 rounded-full bg-current" />
              RECORDING
            </Badge>
            <Separator orientation="vertical" className="h-6" />
            <Avatar className="h-10 w-10">
              <AvatarFallback>AT</AvatarFallback>
            </Avatar>
            <Skeleton className="w-16 h-16 rounded-2xl" />
            <Skeleton className="w-32 h-6" />
          </div>
          <Separator />
        </Section>

        <Section title="Form controls">
          <div className="grid md:grid-cols-2 gap-6">
            <div className="space-y-2">
              <Label htmlFor="ds-title">Recording Title</Label>
              <Input id="ds-title" placeholder="e.g., Q3 Marketing Review" className="bg-foreground/5 border-border" />
              <Input placeholder="Email" />
              <Input placeholder="Disabled" disabled />
            </div>
            <div className="space-y-2">
              <Label>Spoken Language</Label>
              <Select defaultValue="en">
                <SelectTrigger className="w-[140px] h-8 text-xs">
                  <SelectValue placeholder="Select language" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="en">English</SelectItem>
                  <SelectItem value="es">Spanish</SelectItem>
                </SelectContent>
              </Select>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm">
                    Open menu
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuItem>Rename</DropdownMenuItem>
                  <DropdownMenuItem busyLabel="Working…" onSelect={() => new Promise<void>((resolve) => setTimeout(resolve, 2000))}>
                    Slow action
                  </DropdownMenuItem>
                  <DropdownMenuItem destructive>Delete</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </Section>

        <Section title="Cards and alerts">
          <div className="grid md:grid-cols-2 gap-6">
            <Card className="bg-card border-border">
              <CardContent className="p-6">
                <div className="flex items-start justify-between mb-4">
                  <div className="w-10 h-10 rounded-lg bg-secondary flex items-center justify-center">
                    <FileText className="w-5 h-5 text-muted-foreground" />
                  </div>
                  <span className="text-xs text-muted-foreground font-mono">01/12/2026</span>
                </div>
                <h3 className="text-lg font-semibold text-foreground mb-2">Intro to Biology</h3>
                <p className="text-sm text-muted-foreground line-clamp-2">Welcome to introduction to biology.</p>
              </CardContent>
            </Card>
            <div className="space-y-4">
              <Alert>
                <AlertTitle>Create a folder first</AlertTitle>
                <AlertDescription>You need at least one folder before you can create recordings.</AlertDescription>
              </Alert>
              <Alert variant="destructive">
                <AlertTitle>Something went wrong</AlertTitle>
                <AlertDescription>Failed to load dashboard data</AlertDescription>
              </Alert>
            </div>
          </div>
        </Section>

        <Section title="Surfaces and utilities">
          <div className="grid md:grid-cols-3 gap-6">
            <div className="dotted-background h-32 rounded-xl border border-border" />
            <div className="bg-card/50 backdrop-blur rounded-xl border border-border h-32 p-4">
              <ScrollArea className="h-full">
                <p className="text-sm text-foreground leading-relaxed">
                  Scroll area. Living organisms share several properties: organization, metabolism,
                  homeostasis, growth, reproduction and response to stimuli.
                </p>
              </ScrollArea>
            </div>
            <div className="flex items-center justify-center gap-3 rounded-xl border border-border bg-card">
              <span className="w-3 h-3 rounded-full bg-recording-red animate-pulse-recording" />
              <div className="w-1 h-8 bg-primary rounded-full" />
              <div className="w-1 h-4 bg-primary rounded-full" />
              <div className="w-1 h-6 bg-primary rounded-full" />
            </div>
          </div>
        </Section>

        <Section title="Dialog">
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="outline">Open dialog</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Stop recording?</DialogTitle>
                <DialogDescription>
                  Once you stop this recording, you will not be able to resume it.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter className="mt-4">
                <Button variant="outline">Continue recording</Button>
                <Button variant="destructive">
                  <Square className="w-4 h-4 mr-2 fill-current" />
                  Stop &amp; Save
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </Section>
      </div>
    </div>
  );
}
