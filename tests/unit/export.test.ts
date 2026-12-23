import { describe, expect, it } from "vitest";
import type { DashboardData, DashboardRecording } from "@/lib/dashboard";
import { exportEntries, exportFileName, exportHeader, exportSection, exportTimeZone } from "@/lib/export";

const folder = (id: string, name: string, parent_id: string | null = null) => ({ id, name, parent_id, created_at: "", updated_at: "" });
const recording = (over: Partial<DashboardRecording> = {}): DashboardRecording => ({
  id: "r",
  title: "Cells",
  created_at: "2026-01-12T19:30:00Z",
  duration: 754,
  status: "ready",
  language: "en",
  folder_id: null,
  preview: "",
  ...over,
});
const section = (content: { transcript?: string; summary?: string | null; marks?: number[] } = {}, over: Partial<DashboardRecording> = {}) =>
  exportSection({ recording: recording(over), folder: "Home" }, { transcript: "", summary: null, marks: [], ...content }, "UTC");
/** The lines a Markdown viewer would take as headings. */
const headings = (markdown: string) => markdown.match(/^ {0,3}#{1,6} .*$/gm);
/** Newer ICU puts a narrow space before AM and PM. */
const spaces = (text: string) => text.replace(/\u202f/g, " ");

describe("exportEntries", () => {
  it("lists Home first, then folders in sidebar order, oldest first in each, with their paths", () => {
    const data: DashboardData = {
      folders: [folder("b", "Week 10", "s"), folder("s", "School"), folder("a", "Week 2", "s")],
      recordings: [
        recording({ id: "ten", folder_id: "b" }),
        recording({ id: "newer", folder_id: "a", created_at: "2026-02-02T00:00:00Z" }),
        recording({ id: "older", folder_id: "a", created_at: "2026-02-01T00:00:00Z" }),
        recording({ id: "loose" }),
        recording({ id: "orphan", folder_id: "gone", created_at: "2026-03-01T00:00:00Z" }),
      ],
    };
    expect(exportEntries(data).map((e) => [e.recording.id, e.folder])).toEqual([
      ["loose", "Home"],
      ["orphan", "Home"],
      ["older", "Home / School / Week 2"],
      ["newer", "Home / School / Week 2"],
      ["ten", "Home / School / Week 10"],
    ]);
  });
});

describe("time zones", () => {
  it("uses the browser's, and UTC for none or an unknown one", () => {
    expect(exportTimeZone("Asia/Tokyo")).toBe("Asia/Tokyo");
    expect(exportTimeZone(null)).toBe("UTC");
    expect(exportTimeZone('x"\r\n')).toBe("UTC");
  });

  it("dates the file and its header where the user is", () => {
    const now = new Date("2026-01-12T20:00:00Z");
    expect(exportFileName(now, "UTC")).toBe("crab-ai-export-2026-01-12.md");
    expect(exportFileName(now, "Asia/Tokyo")).toBe("crab-ai-export-2026-01-13.md");
    expect(spaces(exportHeader(1, now, "Asia/Tokyo"))).toBe(
      "# Crab.ai export\n\nExported January 13, 2026 at 5:00 AM (Asia/Tokyo). 1 recording. Recordings in Trash are not included.\n",
    );
  });

  it("says when there is nothing to export", () => {
    expect(exportHeader(0, new Date(), "UTC")).toContain("You have no recordings to export.");
    expect(exportHeader(2, new Date(), "UTC")).toContain("2 recordings.");
  });
});

describe("exportSection", () => {
  it("gives the title, folder, date, language, duration, summary and transcript", () => {
    const text = exportSection(
      { recording: recording(), folder: "Home / School" },
      { transcript: "First.\n\nSecond.", summary: "Short.", marks: [] },
      "America/New_York",
    );
    expect(spaces(text)).toBe(
      "\n## Cells\n\n- Folder: Home / School\n- Recorded: January 12, 2026 at 2:30 PM\n- Language: English\n- Duration: 12:34\n\n" +
        "### Summary\n\nShort.\n\n### Transcript\n\nFirst.\n\nSecond.\n",
    );
  });

  it("lists marked moments with the details, only when there are any", () => {
    expect(section({ marks: [754, 2410] })).toContain("- Duration: 12:34\n- Marked: 12:34, 40:10\n");
    expect(section()).not.toContain("Marked");
  });

  it("leaves out a missing summary and says there is no transcript", () => {
    const text = section({ summary: "  " });
    expect(text).not.toContain("### Summary");
    expect(text).toContain("### Transcript\n\nNo transcript available yet...\n");
  });

  it("keeps Japanese as it is", () => {
    const text = section({ transcript: "こんにちは。" }, { title: "日本語の授業", language: "ja" });
    expect(text).toContain("## 日本語の授業\n");
    expect(text).toContain("- Language: Japanese\n");
    expect(text).toContain("こんにちは。");
  });

  it("keeps headings and markup inside a title or folder name from changing the outline", () => {
    const text = exportSection(
      { recording: recording({ title: "# One\n## Two *x* <img> C# snake_case #" }), folder: "Home / [a](b)" },
      { transcript: "", summary: null, marks: [] },
      "UTC",
    );
    expect(headings(text)).toEqual(["## # One ## Two \\*x\\* \\<img> C# snake_case \\#", "### Transcript"]);
    expect(text).toContain("- Folder: Home / \\[a\\](b)\n");
  });

  it("keeps speech from becoming headings, lists, code or HTML", () => {
    const text = section({ transcript: "# not a heading\n``` not code\n- not a list\n1. not numbered\n---\n  <b> ![x](https://a.test/p)" });
    expect(text).toContain(
      "\\# not a heading\n\\``` not code\n\\- not a list\n1\\. not numbered\n\\---\n\\<b> !\\[x](https://a.test/p)\n",
    );
  });

  it("moves a summary's headings below its own", () => {
    const text = section({ summary: "# Top\ntext\n## Under\n#### Deepest" });
    expect(headings(text)).toEqual(["## Cells", "### Summary", "#### Top", "##### Under", "###### Deepest", "### Transcript"]);
    expect(headings(section({ summary: "##### Small" }))).toContain("##### Small");
    expect(section({ summary: "Not a title\n---" })).toContain("Not a title\n\n---");
  });

  it("leaves a summary's code as written, and closes a block left open", () => {
    const summary = "Use `Vec<T>` <script>\n```c\n#include <stdio.h>\n# not a heading\n```\n~~~~\nopen";
    expect(section({ summary })).toContain(
      "Use `Vec<T>` \\<script>\n```c\n#include <stdio.h>\n# not a heading\n```\n~~~~\nopen\n~~~~\n\n### Transcript",
    );
  });
});
