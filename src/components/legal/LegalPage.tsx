"use client";

import Image from "next/image";
import Link from "next/link";
import type { Route } from "next";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Mic } from "lucide-react";
import appIcon from "@/app/icon.svg";
import { cn } from "@/lib/utils";

export interface LegalSection {
  id: string;
  title: string;
  /** Each entry is a paragraph; a string array is rendered as a bullet list. */
  body: (string | string[])[];
}

interface LegalPageProps {
  title: string;
  summary: string;
  lastUpdated: string;
  sections: LegalSection[];
  /** The other legal page, linked at the bottom. */
  related: { href: Route; label: string };
}

/** How far below the top of the scroll area a section must reach to count as "current". */
const ACTIVE_OFFSET = 120;

/**
 * Shared layout for the public legal pages (/terms, /privacy).
 * The page itself never scrolls: the header and the table of contents stay put,
 * and only the content column scrolls. The table of contents highlights the
 * section currently being read.
 */
export function LegalPage({ title, summary, lastUpdated, sections, related }: LegalPageProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [activeId, setActiveId] = useState(sections[0]?.id);
  /** Set while a click-triggered smooth scroll runs, so the clicked section stays highlighted. */
  const clickLock = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;

    const update = () => {
      if (clickLock.current) {
        // Still scrolling from a click: wait until scrolling settles, then release.
        clearTimeout(clickLock.current);
        clickLock.current = setTimeout(() => (clickLock.current = null), 150);
        return;
      }

      const containerTop = container.getBoundingClientRect().top;
      const maxScroll = container.scrollHeight - container.clientHeight;

      // The scroll position at which each section's heading reaches the "current" line.
      const triggers = sections.map((s) => {
        const el = document.getElementById(s.id);
        if (!el) return Infinity;
        return el.getBoundingClientRect().top - containerTop + container.scrollTop - ACTIVE_OFFSET;
      });

      // Short sections near the end can never reach that line, because the content
      // runs out first. Spread their triggers evenly over the last stretch of scroll
      // so each one still gets highlighted on the way down.
      const firstUnreachable = triggers.findIndex((t) => t > maxScroll);
      if (firstUnreachable !== -1) {
        const start = firstUnreachable > 0 ? Math.max(0, triggers[firstUnreachable - 1]) : 0;
        const count = triggers.length - firstUnreachable;
        const step = (maxScroll - start) / count;
        for (let i = 0; i < count; i++) triggers[firstUnreachable + i] = start + step * (i + 1);
      }

      let current = sections[0]?.id;
      triggers.forEach((t, i) => {
        if (container.scrollTop >= t - 1) current = sections[i].id;
      });
      setActiveId(current);
    };

    update();
    container.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      container.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      if (clickLock.current) clearTimeout(clickLock.current);
    };
  }, [sections]);

  const scrollTo = (id: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    setActiveId(id);
    // Released by the scroll handler once scrolling stops (or right away if there is nothing to scroll).
    if (clickLock.current) clearTimeout(clickLock.current);
    clickLock.current = setTimeout(() => (clickLock.current = null), 150);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    history.replaceState(null, "", `#${id}`);
  };

  return (
    <div className="relative flex h-screen flex-col overflow-hidden dotted-background">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-40 -left-40 h-[36rem] w-[36rem] rounded-full bg-primary/10 blur-3xl"
      />

      <header className="relative z-10 shrink-0 border-b border-border/60 bg-background/70 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6 sm:px-10">
          <Link href="/" className="flex items-center gap-2">
            <div className="relative flex h-9 w-9 items-center justify-center">
              <Image src={appIcon} alt="" fill className="object-contain" />
              <Mic className="relative h-4 w-4 text-white" />
            </div>
            <span className="text-xl font-bold text-primary">Crab.ai</span>
          </Link>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Crab.ai
          </Link>
        </div>
      </header>

      <div className="relative mx-auto grid min-h-0 w-full max-w-6xl flex-1 grid-rows-[minmax(0,1fr)] gap-10 px-6 sm:px-10 lg:grid-cols-[14rem_1fr]">
        <nav aria-label="On this page" className="hidden pt-14 lg:block">
          <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            On this page
          </p>
          <ol className="space-y-1 border-l border-border">
            {sections.map((s, i) => {
              const active = s.id === activeId;
              return (
                <li key={s.id}>
                  <a
                    href={`#${s.id}`}
                    onClick={scrollTo(s.id)}
                    aria-current={active ? "location" : undefined}
                    className={cn(
                      "-ml-px block border-l-2 py-1 pl-4 text-sm transition-colors",
                      active
                        ? "border-primary font-medium text-primary"
                        : "border-transparent text-muted-foreground hover:border-border hover:text-foreground",
                    )}
                  >
                    {i + 1}. {s.title}
                  </a>
                </li>
              );
            })}
          </ol>
        </nav>

        <div ref={scrollRef} className="min-h-0 overflow-y-auto pt-14 pb-6 -mx-6 px-6 sm:-mx-4 sm:px-4">
          <div className="max-w-3xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-border bg-card/70 px-3 py-1 text-xs font-medium text-muted-foreground backdrop-blur">
              <span className="h-1.5 w-1.5 rounded-full bg-primary" />
              Last updated {lastUpdated}
            </div>
            <h1 className="mt-5 text-4xl sm:text-5xl font-bold tracking-tight text-foreground">{title}</h1>
            <p className="mt-4 text-lg leading-relaxed text-muted-foreground">{summary}</p>
          </div>

          <article className="mt-10 rounded-2xl border border-border bg-card/80 p-6 shadow-xl backdrop-blur sm:p-10">
            <div className="space-y-10">
              {sections.map((s, i) => (
                <section key={s.id} id={s.id} className="scroll-mt-6">
                  <h2 className="flex items-baseline gap-3 text-xl font-semibold text-foreground">
                    <span className="text-sm font-medium text-primary">{String(i + 1).padStart(2, "0")}</span>
                    {s.title}
                  </h2>
                  <div className="mt-3 space-y-3 text-[0.95rem] leading-relaxed text-muted-foreground">
                    {s.body.map((block, j) =>
                      Array.isArray(block) ? (
                        <ul key={j} className="space-y-2 pl-1">
                          {block.map((item) => (
                            <li key={item} className="flex gap-3">
                              <span className="mt-2.5 h-1 w-1 shrink-0 rounded-full bg-primary" />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p key={j}>{block}</p>
                      ),
                    )}
                  </div>
                </section>
              ))}
            </div>

            <div className="mt-12 flex flex-col gap-2 border-t border-border pt-6 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
              <p>Questions? Contact us at support@crab.ai.</p>
              <Link href={related.href} className="font-medium text-primary hover:underline">
                Read our {related.label} →
              </Link>
            </div>
          </article>

          <footer className="py-8 text-center text-sm text-muted-foreground">© 2026 Crab.ai.</footer>
        </div>
      </div>
    </div>
  );
}
