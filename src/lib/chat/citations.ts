import { formatDuration } from "@/lib/dashboard";
import type { ChatAnswerContext } from "@/lib/validation";

/**
 * What an answer cites. Across recordings that is lectures by number, which
 * become the names of the recordings stored with the answer, never an address or
 * a name the model wrote. In a recording's own chat it is times of the lecture.
 */

export interface Citation {
  recordingId: string;
  /** The recording's current title. */
  title: string;
}

export type Citations = ReadonlyMap<number, Citation>;

/** The numbers that can be named: those of recordings that still exist. */
export function citationsOf(context: ChatAnswerContext | null | undefined, titleOf: (recordingId: string) => string | undefined): Citations {
  const citations = new Map<number, Citation>();
  for (const [ref, id] of Object.entries(context?.sources ?? {})) {
    const title = titleOf(id);
    if (title !== undefined) citations.set(Number(ref), { recordingId: id, title });
  }
  return citations;
}

/** The parts of the markdown tree (mdast) this touches. */
interface Node {
  type: string;
  value?: string;
  children?: Node[];
  identifier?: string;
  referenceType?: string;
  data?: { hName: string; hProperties: Record<string, string>; hChildren: { type: "text"; value: string }[] };
}

/** Splits a text at what it cites; without a citation it comes back as one text node. */
type Reader = (text: string) => Node[];

/** "[2]", or several at once: "[1, 3]". */
const CITED = /\[\s*\d{1,3}(?:\s*,\s*\d{1,3})*\s*\]/g;

/** "[12:34]", or several at once: "[0:31, 75:10]". Written as formatDuration() does, so minutes go past 59. */
export const TIMED = /\[\s*\d{1,4}:[0-5]\d(?:\s*,\s*\d{1,4}:[0-5]\d)*\s*\]/g;

// A <cite> element, which markdown can't otherwise produce: raw HTML is skipped.
const citationNode = ({ recordingId, title }: Citation): Node => ({
  type: "citation",
  data: {
    hName: "cite",
    hProperties: { dataRecording: recordingId },
    hChildren: [{ type: "text", value: title }],
  },
});

// A <time> element, which markdown can't otherwise produce either.
const timeNode = (atSeconds: number): Node => ({
  type: "time",
  data: {
    hName: "time",
    hProperties: { dataSeconds: String(atSeconds) },
    hChildren: [{ type: "text", value: formatDuration(atSeconds) }],
  },
});

/** Reads the brackets that `pattern` finds. `nodeOf` gives what one entry in them stands for, or null to leave it as text. */
function reader(pattern: RegExp, nodeOf: (entry: string) => Node | null): Reader {
  return (text) => {
    const nodes: Node[] = [];
    let done = 0;
    const plain = (value: string) => value && nodes.push({ type: "text", value });

    for (const match of text.matchAll(pattern)) {
      const entries = match[0].match(/[\d:]+/g)!.map((entry) => ({ entry, node: nodeOf(entry) }));
      if (entries.every(({ node }) => !node)) continue;
      plain(text.slice(done, match.index));
      for (const { entry, node } of entries) {
        if (node) nodes.push(node);
        else plain(`[${entry}]`);
      }
      done = match.index + match[0].length;
    }
    plain(text.slice(done));
    return nodes;
  };
}

const isCitation = (node: Node | undefined) => node?.type === "citation";
const isSpace = (node: Node | undefined) => node?.type === "text" && !node.value?.trim();

/** Names a lecture once where it is cited several times in a row, and keeps the names of different ones apart. */
function joinCitations(nodes: Node[]): Node[] {
  const joined: Node[] = [];
  for (const node of nodes) {
    if (isCitation(node)) {
      const previous = joined.at(isSpace(joined.at(-1)) ? -2 : -1);
      if (isCitation(previous) && previous!.data!.hProperties.dataRecording === node.data!.hProperties.dataRecording) {
        if (isSpace(joined.at(-1))) joined.pop();
        continue;
      }
      if (isCitation(joined.at(-1))) joined.push({ type: "text", value: " " });
    }
    joined.push(node);
  }
  return joined;
}

function cite(node: Node, read: Reader) {
  if (!node.children) return;
  const children = node.children.flatMap((child) => {
    if (child.type === "text") return read(child.value ?? "");
    // "[1]" with an address defined for it elsewhere in the answer is still our citation.
    if (child.type === "linkReference" && child.referenceType === "shortcut") {
      const cited = read(`[${child.identifier}]`);
      if (cited.some((part) => part.type !== "text")) return cited;
    }
    // A link can't hold another.
    if (child.type !== "link" && child.type !== "linkReference") cite(child, read);
    return [child];
  });
  node.children = joinCitations(children);
}

/** Gives each citation an id by its place in the answer, which stays its own while more text arrives after it. */
function identify(node: Node, idPrefix: string, count = 0): number {
  if (isCitation(node)) {
    node.data!.hProperties.id = `${idPrefix}-${count}`;
    return count + 1;
  }
  return (node.children ?? []).reduce((total, child) => identify(child, idPrefix, total), count);
}

/** A remark plugin that turns the cited numbers in an answer's text into names. Code is left alone. */
export function remarkCitations(citations: Citations, idPrefix: string) {
  const read = reader(CITED, (entry) => {
    const citation = citations.get(Number(entry));
    return citation ? citationNode(citation) : null;
  });
  return (tree: Node) => {
    cite(tree, read);
    identify(tree, idPrefix);
  };
}

/** A remark plugin that turns the times in an answer's text into <time> elements, up to the end of the recording. Code is left alone. */
export function remarkTimes(endSeconds: number) {
  const read = reader(TIMED, (entry) => {
    const [minutes, seconds] = entry.split(":").map(Number);
    const atSeconds = minutes * 60 + seconds;
    return atSeconds <= endSeconds ? timeNode(atSeconds) : null;
  });
  return (tree: Node) => cite(tree, read);
}
