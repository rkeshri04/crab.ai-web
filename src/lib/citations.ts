import type { Route } from "next";
import { recordingHref } from "@/lib/routes";
import type { ChatAnswerContext } from "@/lib/validation";

/**
 * The numbers an answer cites its lectures by. They become links the app builds
 * from the recording ids stored with the answer, never from an address the model
 * wrote.
 */

export interface Citation {
  href: Route;
  title: string;
}

export type Citations = ReadonlyMap<number, Citation>;

/** The numbers that can be linked: those of recordings that still exist. */
export function citationsOf(context: ChatAnswerContext | null | undefined, titleOf: (recordingId: string) => string | undefined): Citations {
  const links = new Map<number, Citation>();
  for (const [ref, id] of Object.entries(context?.sources ?? {})) {
    const title = titleOf(id);
    if (title !== undefined) links.set(Number(ref), { href: recordingHref(id), title });
  }
  return links;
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
const citationNode = (ref: number, { href, title }: Citation): Node => ({
  type: "citation",
  data: {
    hName: "cite",
    hProperties: { dataRef: String(ref), dataHref: href, dataTitle: title },
    hChildren: [{ type: "text", value: `[${ref}]` }],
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
      if (citation) nodes.push(citationNode(ref, citation));
      else plain(`[${ref}]`);
    }
    done = match.index + match[0].length;
  }
  plain(text.slice(done));
  return nodes;
}

function cite(node: Node, citations: Citations) {
  if (!node.children) return;
  node.children = node.children.flatMap((child) => {
    if (child.type === "text") return citeText(child.value ?? "", citations);
    // "[1]" with an address defined for it elsewhere in the answer is still our number.
    if (child.type === "linkReference" && child.referenceType === "shortcut") {
      const ref = Number(child.identifier);
      const citation = citations.get(ref);
      if (citation) return [citationNode(ref, citation)];
    }
    // A link can't hold another.
    if (child.type !== "link" && child.type !== "linkReference") cite(child, citations);
    return [child];
  });
}

/** A remark plugin that marks the cited numbers in an answer's text. Code is left alone. */
export function remarkCitations(citations: Citations) {
  return (tree: Node) => cite(tree, citations);
}
