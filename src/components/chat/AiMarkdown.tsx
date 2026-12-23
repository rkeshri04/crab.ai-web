import ReactMarkdown, { type Components, type Options } from "react-markdown";
import { Citation } from "@/components/chat/Citation";
import { TimeLink } from "@/components/chat/TimeLink";
import { useMoments } from "@/context/MomentsContext";
import { remarkCitations, remarkTimes, type Citations } from "@/lib/chat/citations";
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
  cite: ({ id, node, children }) => {
    const { dataRecording, dataSeconds, dataContinued } = node!.properties;
    return (
      <Citation
        id={id!}
        recordingId={String(dataRecording)}
        title={String(children)}
        atSeconds={dataSeconds === undefined ? undefined : Number(dataSeconds)}
        continued={dataContinued !== undefined}
      />
    );
  },
  // Only remarkTimes() makes these.
  time: ({ node }) => <TimeLink atSeconds={Number(node!.properties.dataSeconds)} />,
};

interface AiMarkdownProps {
  children: string;
  /** The lectures its numbers stand for. Not given where answers don't cite any by number. */
  citations?: Citations;
  /** What the ids of its citations start with; needed when a page has several answers. */
  citationIds?: string;
}

/** An answer. In a recording's own chat, the times it cites go to their moment. */
export function AiMarkdown({ children, citations, citationIds = "citation" }: AiMarkdownProps) {
  const moments = useMoments();
  const plugins: Options["remarkPlugins"] = [];
  if (citations) plugins.push([remarkCitations, citations, citationIds]);
  if (moments) plugins.push([remarkTimes, moments.endSeconds]);

  return (
    <ReactMarkdown components={components} remarkPlugins={plugins}>
      {children}
    </ReactMarkdown>
  );
}
