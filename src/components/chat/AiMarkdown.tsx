import ReactMarkdown, { type Components } from "react-markdown";
import type { Route } from "next";
import { AppLink } from "@/components/layout/AppLink";
import { remarkCitations, type Citations } from "@/lib/chat/citations";
import { safeLink } from "@/lib/safe-link";

/**
 * Markdown written by the model, which a lecture's words can steer. So it can't
 * load anything (no images: their address could carry data away), holds no raw
 * HTML, and its links say where they go.
 */
const components: Components = {
  img: ({ alt }) => (alt ? <span>{alt}</span> : null),
  a: ({ href, children }) => {
    const url = safeLink(href);
    if (!url) return <span>{children}</span>;
    const showsAddress = children === url || `${String(children)}/` === url;
    return (
      <>
        <a href={url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 [overflow-wrap:anywhere]">
          {children}
        </a>
        {!showsAddress && <span className="text-muted-foreground [overflow-wrap:anywhere]"> ({url})</span>}
      </>
    );
  },
  // Only remarkCitations() makes these, with an address the app built.
  cite: ({ node }) => {
    const { dataRef, dataHref, dataTitle } = node!.properties;
    return (
      <AppLink
        href={dataHref as Route}
        aria-label={`Source ${dataRef}: ${dataTitle}`}
        title={String(dataTitle)}
        className="rounded font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        [{String(dataRef)}]
      </AppLink>
    );
  },
};

interface AiMarkdownProps {
  children: string;
  /** The lectures its numbers stand for. */
  citations?: Citations;
}

export function AiMarkdown({ children, citations }: AiMarkdownProps) {
  return (
    <ReactMarkdown components={components} remarkPlugins={citations?.size ? [[remarkCitations, citations]] : []}>
      {children}
    </ReactMarkdown>
  );
}
