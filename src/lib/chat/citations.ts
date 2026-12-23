import { formatDuration } from "@/lib/dashboard";
import type { ChatAnswerContext } from "@/lib/validation";

/**
 * What an answer cites. Across recordings that is lectures by number, some with a
 * time, which become the names of the recordings stored with the answer, never an
 * address or a name the model wrote. In a recording's own chat it is times of the
 * lecture.
 */

/** What is known of a recording that an answer can cite. */
export interface CitedLecture {
  /** Its current title. */
  title: string;
  /** Its length. A later time can't be right. */
  seconds: number;
}

export interface Citation extends CitedLecture {
  recordingId: string;
}

export type Citations = ReadonlyMap<number, Citation>;

/** The numbers that can be named: those of recordings that still exist. */
export function citationsOf(
  context: ChatAnswerContext | null | undefined,
  lectureOf: (recordingId: string) => CitedLecture | undefined,
): Citations {
  const citations = new Map<number, Citation>();
  for (const [ref, id] of Object.entries(context?.sources ?? {})) {
    const lecture = lectureOf(id);
    if (lecture) citations.set(Number(ref), { recordingId: id, title: lecture.title, seconds: lecture.seconds });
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

/**
 * "[2]" or "[2 @ 12:34]", or several at once: "[1, 3]", "[2 @ 12:34, 15:02, 3 @ 0:31]".
 * Whatever follows an "@" counts, even if it is no time, and so does one that breaks
 * off at the end, as in an answer that is still arriving or was stopped: the reader
 * should never see the "@".
 */
export const CITED = /\[\s*\d{1,3}(?:\s*,\s*\d{1,3})*\s*(?:\]|@[^[\]]*\]|@[\d:,@\s–-]*$)/g;

/** "[12:34]", or several at once: "[0:31, 75:10]". Written as formatDuration() does, so minutes go past 59. */
export const TIMED = /\[\s*\d{1,4}:[0-5]\d(?:\s*,\s*\d{1,4}:[0-5]\d)*\s*\]/g;

/** One lecture that brackets cite, with the time if they give one. */
export interface CitedPlace {
  ref: number;
  atSeconds: number | null;
}

/** The start of a range counts: "12:34-15:02". */
const LEADING_TIME = /^(\d{1,4}):([0-5]\d)(?![\d:])/;

function secondsOf(time: string): number | null {
  const [, minutes, seconds] = LEADING_TIME.exec(time) ?? [];
  return minutes === undefined ? null : Number(minutes) * 60 + Number(seconds);
}

/** What brackets found by CITED stand for. A time without a number belongs to the lecture before it. */
export function readCited(brackets: string): CitedPlace[] {
  const closed = brackets.endsWith("]");
  const entries = brackets.slice(1, closed ? -1 : undefined).split(",");
  // Its number may still be missing digits, or be the minutes of a time.
  if (!closed && !entries.at(-1)!.includes("@")) entries.pop();

  const places: CitedPlace[] = [];
  for (const entry of entries) {
    const [, ref, time] = /^\s*(\d{1,3})\s*(?:@\s*(.*))?$/s.exec(entry) ?? [];
    if (ref !== undefined) {
      places.push({ ref: Number(ref), atSeconds: secondsOf(time ?? "") });
      continue;
    }
    const atSeconds = secondsOf(entry.replace(/^[\s@]+/, ""));
    if (atSeconds !== null) places.push({ ref: places.at(-1)!.ref, atSeconds });
  }
  return places;
}

// A <cite> element, which markdown can't otherwise produce: raw HTML is skipped.
const citationNode = ({ recordingId, title }: Citation, atSeconds: number | null): Node => ({
  type: "citation",
  data: {
    hName: "cite",
    hProperties: { dataRecording: recordingId, ...(atSeconds !== null && { dataSeconds: String(atSeconds) }) },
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

const textNode = (value: string): Node => ({ type: "text", value });

/** Reads the brackets that `pattern` finds. `nodesOf` gives what they stand for, or null to leave them as text. */
function reader(pattern: RegExp, nodesOf: (brackets: string) => Node[] | null): Reader {
  return (text) => {
    const nodes: Node[] = [];
    let done = 0;
    for (const match of text.matchAll(pattern)) {
      const cited = nodesOf(match[0]);
      if (!cited) continue;
      if (match.index > done) nodes.push(textNode(text.slice(done, match.index)));
      nodes.push(...cited);
      done = match.index + match[0].length;
    }
    if (done < text.length) nodes.push(textNode(text.slice(done)));
    return nodes;
  };
}

const isCitation = (node: Node | undefined) => node?.type === "citation";
const isSpace = (node: Node | undefined) => node?.type === "text" && !node.value?.trim();

/**
 * Names a lecture once where it is cited several times in a row, leaving only the
 * times of the others, and keeps what comes together apart.
 */
function joinCitations(nodes: Node[]): Node[] {
  const joined: Node[] = [];
  for (const node of nodes) {
    if (isCitation(node)) {
      const previous = joined.at(isSpace(joined.at(-1)) ? -2 : -1);
      const place = node.data!.hProperties;
      const before = isCitation(previous) ? previous!.data!.hProperties : null;
      if (before?.dataRecording === place.dataRecording) {
        if (place.dataSeconds === undefined || place.dataSeconds === before.dataSeconds) {
          if (isSpace(joined.at(-1))) joined.pop();
          continue;
        }
        place.dataContinued = "true";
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
      const brackets = `[${child.identifier}]`;
      const cited = read(brackets);
      if (cited.length > 1 || cited[0].value !== brackets) return cited;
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

/**
 * A remark plugin that turns the lectures cited in an answer's text into names, with
 * their times. A lecture it can't name stays a number, and a time past the end of its
 * lecture is dropped. Code is left alone.
 */
export function remarkCitations(citations: Citations, idPrefix: string) {
  const read = reader(CITED, (brackets) => {
    const nodes: Node[] = [];
    for (const { ref, atSeconds } of readCited(brackets)) {
      const citation = citations.get(ref);
      if (citation) {
        nodes.push(citationNode(citation, atSeconds !== null && atSeconds <= citation.seconds ? atSeconds : null));
      } else if (nodes.at(-1)?.value !== `[${ref}]`) {
        nodes.push(textNode(`[${ref}]`));
      }
    }
    return nodes.some(isCitation) || brackets.includes("@") ? nodes : null;
  });
  return (tree: Node) => {
    cite(tree, read);
    identify(tree, idPrefix);
  };
}

/** A remark plugin that turns the times in an answer's text into <time> elements, up to the end of the recording. Code is left alone. */
export function remarkTimes(endSeconds: number) {
  const read = reader(TIMED, (brackets) => {
    const nodes = brackets.match(/[\d:]+/g)!.map((time) => {
      const atSeconds = secondsOf(time)!;
      return atSeconds <= endSeconds ? timeNode(atSeconds) : textNode(`[${time}]`);
    });
    return nodes.some((node) => node.type === "time") ? nodes : null;
  });
  return (tree: Node) => cite(tree, read);
}
