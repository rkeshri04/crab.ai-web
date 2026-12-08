import type { ReactNode } from "react";
import { Brand } from "@/components/layout/Brand";
import { Card, CardContent } from "@/components/ui/card";

/** A page of its own, outside the app, for one step of signing in. */
export function AuthCard({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 px-6 py-12 dotted-background">
      <Brand size="header" />
      <Card className="w-full max-w-md border-border/50 shadow-xl">
        <CardContent className="space-y-6 p-8">
          <div className="space-y-2 text-center">
            <h1 className="text-2xl font-bold text-foreground">{title}</h1>
            <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{description}</p>
          </div>
          {children}
        </CardContent>
      </Card>
    </main>
  );
}
