import ReactMarkdown, { type Components } from "react-markdown";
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
};

export function AiMarkdown({ children }: { children: string }) {
  return <ReactMarkdown components={components}>{children}</ReactMarkdown>;
}
