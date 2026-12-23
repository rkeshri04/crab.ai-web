import ReactMarkdown, { type Components } from "react-markdown";
import { Citation } from "@/components/chat/Citation";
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
  // Only remarkCitations() makes these, from the recordings stored with the answer.
  cite: ({ id, node, children }) => <Citation id={id!} recordingId={String(node!.properties.dataRecording)} title={String(children)} />,
};

interface AiMarkdownProps {
  children: string;
  /** The lectures its numbers stand for. */
  citations?: Citations;
  /** What the ids of its citations start with; needed when a page has several answers. */
  citationIds?: string;
}

export function AiMarkdown({ children, citations, citationIds = "citation" }: AiMarkdownProps) {
  return (
    <ReactMarkdown components={components} remarkPlugins={citations?.size ? [[remarkCitations, citations, citationIds]] : []}>
      {children}
    </ReactMarkdown>
  );
}
