import type { ChatAnswerContext } from "@/lib/validation";

/**
 * The numbers an answer cites its lectures by. They become the names of the
 * recordings stored with the answer, never an address or a name the model wrote.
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

/** "[2]", or several at once: "[1, 3]". */
const CITED = /\[\s*\d{1,3}(?:\s*,\s*\d{1,3})*\s*\]/g;

// A <cite> element, which markdown can't otherwise produce: raw HTML is skipped.
const citationNode = ({ recordingId, title }: Citation): Node => ({
  type: "citation",
  data: {
    hName: "cite",
    hProperties: { dataRecording: recordingId },
    hChildren: [{ type: "text", value: title }],
  },
});

function citeText(text: string, citations: Citations): Node[] {
  const nodes: Node[] = [];
  let done = 0;
  const plain = (value: string) => value && nodes.push({ type: "text", value });

  for (const match of text.matchAll(CITED)) {
    const refs = match[0].match(/\d+/g)!.map(Number);
    if (!refs.some((ref) => citations.has(ref))) continue;
    plain(text.slice(done, match.index));
    for (const ref of refs) {
      const citation = citations.get(ref);
      if (citation) nodes.push(citationNode(citation));
      else plain(`[${ref}]`);
    }
    done = match.index + match[0].length;
  }
  plain(text.slice(done));
  return nodes;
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

function cite(node: Node, citations: Citations) {
  if (!node.children) return;
  const children = node.children.flatMap((child) => {
    if (child.type === "text") return citeText(child.value ?? "", citations);
    // "[1]" with an address defined for it elsewhere in the answer is still our number.
    if (child.type === "linkReference" && child.referenceType === "shortcut") {
      const ref = Number(child.identifier);
      const citation = citations.get(ref);
      if (citation) return [citationNode(citation)];
    }
    // A link can't hold another.
    if (child.type !== "link" && child.type !== "linkReference") cite(child, citations);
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
  return (tree: Node) => {
    cite(tree, citations);
    identify(tree, idPrefix);
  };
}
