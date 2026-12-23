import { formatDuration, languageBadge, NO_TRANSCRIPT, type DashboardData, type DashboardRecording } from "@/lib/dashboard";
import { buildFolderTree, groupByFolder, listFolders, pathLabel, pathTo } from "@/lib/folder-tree";

/**
 * The Markdown file of "Export my data": a header, then one section per
 * recording. Titles, folder names, transcripts and summaries are other people's
 * words as far as Markdown goes, so none of them may add a heading to the file's
 * outline, swallow what follows or make a viewer load something.
 */

export interface ExportEntry {
  recording: DashboardRecording;
  /** "Home / School / Math". */
  folder: string;
}

/** Every recording with its folder path: Home first, then folders as the sidebar lists them, oldest first in each. */
export function exportEntries({ folders, recordings }: DashboardData): ExportEntry[] {
  const tree = buildFolderTree(folders);
  const groups = groupByFolder(tree, recordings);
  return [null, ...listFolders(tree).map(({ folder }) => folder.id)].flatMap((id) => {
    const folder = pathLabel(pathTo(tree, id));
    const inFolder = [...(groups.get(id) ?? [])].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
    return inFolder.map((recording) => ({ recording, folder }));
  });
}

/** The browser's time zone, so dates read as they do in the app; UTC when it sends none we know. */
export function exportTimeZone(requested: string | null): string {
  if (!requested) return "UTC";
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: requested }).resolvedOptions().timeZone;
  } catch {
    return "UTC";
  }
}

const formatDate = (date: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeStyle: "short", timeZone }).format(date);

/** "crab-ai-export-2026-01-12.md", dated where the user is. */
export function exportFileName(now: Date, timeZone: string): string {
  // en-CA writes dates as YYYY-MM-DD.
  return `crab-ai-export-${new Intl.DateTimeFormat("en-CA", { timeZone }).format(now)}.md`;
}

/** Keeps a "<" from opening an HTML tag and "![" from loading an image. */
function disarm(text: string): string {
  return text
    .replace(/(\\*)<(?=[A-Za-z!/?])/g, (match, slashes: string) => (slashes.length % 2 ? match : `${slashes}\\<`))
    .replaceAll("![", "!\\[");
}

/** A title or folder path on one line, shown as typed. Underscores inside words are left alone. */
function inline(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\\`*[\]<]|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])|#(?=#*$)/gu, "\\$&");
}

/** Speech as plain paragraphs: a line that would start a heading, list, quote or code block doesn't. */
function plainText(text: string): string {
  return text
    .split("\n")
    .map((line) =>
      disarm(line.trimStart().replaceAll("\\", "\\\\"))
        .replace(/^(\d{1,9})([.)])(?=\s|$)/, "$1\\$2")
        .replace(/^(?=[#>+\-*=_~`|])/, "\\"),
    )
    .join("\n");
}

/** The heading level the largest heading of a summary gets, below the section's own "### Summary". */
const SUMMARY_HEADING_LEVEL = 4;

/**
 * A stored summary, which is Markdown already: its headings move below the
 * section's, and a code block left open is closed so it ends with the summary.
 */
function nestedMarkdown(markdown: string): string {
  let fence = "";
  const lines = markdown.trim().split(/\r?\n/).map((text) => {
    const marker = /^\s*(`{3,}|~{3,})(.*)$/.exec(text);
    const code = fence !== "" || marker !== null;
    if (fence === "" && marker) fence = marker[1];
    else if (marker && marker[1].startsWith(fence) && !marker[2].trim()) fence = "";
    return { text, code, level: code ? 0 : (/^ {0,3}(#{1,6})(?=\s|$)/.exec(text)?.[1].length ?? 0) };
  });
  const largest = Math.min(...lines.flatMap(({ level }) => (level ? [level] : [])));
  const shift = Math.max(0, SUMMARY_HEADING_LEVEL - largest);

  const out: string[] = [];
  for (const { text, code, level } of lines) {
    if (code) {
      out.push(text);
      continue;
    }
    // "---" or "===" right under a line of text would turn that line into a heading.
    if (/^ {0,3}(=+|-+)\s*$/.test(text) && out.at(-1)?.trim()) out.push("");
    const moved = level ? text.replace(/#+/, "#".repeat(Math.min(6, level + shift))) : text;
    // Inline code is shown as written, so only what is outside it is disarmed.
    out.push(moved.split(/(`[^`]*`)/).map((part, i) => (i % 2 ? part : disarm(part))).join(""));
  }
  if (fence) out.push(fence);
  return out.join("\n");
}

const blocks = (...parts: (string | false)[]) => `${parts.filter(Boolean).join("\n\n")}\n`;

export function exportHeader(count: number, now: Date, timeZone: string): string {
  const total = count === 0 ? "You have no recordings to export." : `${count} ${count === 1 ? "recording" : "recordings"}.`;
  return blocks(
    "# Crab.ai export",
    `Exported ${formatDate(now, timeZone)} (${timeZone}). ${total} Recordings in Trash are not included.`,
  );
}

/** One recording's section, starting with a blank line so sections can simply follow each other. */
export function exportSection(
  { recording, folder }: ExportEntry,
  { transcript, summary, marks }: { transcript: string; summary: string | null; marks: number[] },
  timeZone: string,
): string {
  const details = [
    `- Folder: ${inline(folder)}`,
    `- Recorded: ${formatDate(new Date(recording.created_at), timeZone)}`,
    `- Language: ${languageBadge(recording.language)}`,
    `- Duration: ${formatDuration(recording.duration)}`,
    marks.length > 0 && `- Marked: ${marks.map(formatDuration).join(", ")}`,
  ]
    .filter(Boolean)
    .join("\n");
  return `\n${blocks(
    `## ${inline(recording.title)}`,
    details,
    !!summary?.trim() && `### Summary\n\n${nestedMarkdown(summary)}`,
    `### Transcript\n\n${transcript ? plainText(transcript) : NO_TRANSCRIPT}`,
  )}`;
}
