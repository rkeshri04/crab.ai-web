import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AiMarkdown } from "@/components/chat/AiMarkdown";
import { describeAnswerContext } from "@/lib/chat/chats";
import { citationsOf } from "@/lib/chat/citations";

const context = { used: 2, shortened: 0, leftOut: 0, sources: { "1": "first", "2": "second", "3": "deleted" } };
const titles = new Map([
  ["first", "Lecture one"],
  ["second", "Lecture two"],
]);
const citations = citationsOf(context, (id) => titles.get(id));

const render = (markdown: string) =>
  renderToStaticMarkup(createElement(AiMarkdown, { citations } as ComponentProps<typeof AiMarkdown>, markdown));
const links = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);

describe("citationsOf", () => {
  it("links only the recordings that still exist", () => {
    expect([...citations]).toEqual([
      [1, { href: "/r/first", title: "Lecture one" }],
      [2, { href: "/r/second", title: "Lecture two" }],
    ]);
    expect(citationsOf(null, () => "x").size).toBe(0);
  });
});

describe("citations in an answer", () => {
  it("turns a cited number into a link to its recording, named for screen readers", () => {
    const html = render("Plants make sugar [1].");
    expect(html).toContain('href="/r/first"');
    expect(html).toContain('aria-label="Source 1: Lecture one"');
    expect(html).toContain(">[1]</a>");
  });

  it("links numbers that come together", () => {
    expect(links(render("Both say so [1][2]."))).toEqual(["/r/first", "/r/second"]);
    expect(links(render("Both say so [1, 2]."))).toEqual(["/r/first", "/r/second"]);
    expect(links(render("- **Bold [2]** item"))).toEqual(["/r/second"]);
  });

  it("leaves numbers it has no recording for as text", () => {
    const html = render("See [3], [99] and [2, 3].");
    expect(links(html)).toEqual(["/r/second"]);
    expect(html).toContain("See [3], [99] and ");
    expect(html).toContain("[3].");
  });

  it("leaves code alone", () => {
    expect(links(render("`a[1]`\n\n```\nb[2]\n```"))).toEqual([]);
  });

  it("never takes a citation's address from the model", () => {
    // An address defined for the number is ignored.
    expect(links(render("See [1].\n\n[1]: https://evil.example/x"))).toEqual(["/r/first"]);
    // A written link stays what it is, and a link into the app stays refused.
    expect(links(render("[1](https://evil.example/x)"))).toEqual(["https://evil.example/x"]);
    expect(links(render("[2](/r/other)"))).toEqual([]);
    expect(links(render('<cite data-href="/trash">[9]</cite>'))).toEqual([]);
  });

  it("links nothing without sources", () => {
    expect(renderToStaticMarkup(createElement(AiMarkdown, null, "See [1]."))).toBe("<p>See [1].</p>");
  });
});

describe("describeAnswerContext", () => {
  it("says how many recordings were used", () => {
    expect(describeAnswerContext(context)).toEqual({ summary: "Used 2 recordings", hint: null });
    expect(describeAnswerContext({ ...context, used: 1 }).summary).toBe("Used 1 recording");
    expect(describeAnswerContext({ ...context, used: 0 }).summary).toBe("Used no recordings");
  });

  it("says when the lectures were chosen for the question", () => {
    expect(describeAnswerContext({ ...context, routed: true }).summary).toBe("Used 2 recordings · chosen for your question");
    const { summary, hint } = describeAnswerContext({ ...context, used: 3, leftOut: 9, routed: true });
    expect(summary).toBe("Used 3 recordings · chosen for your question · 9 left out");
    expect(hint).toContain("@");
    expect(describeAnswerContext({ ...context, used: 0, routed: true }).summary).toBe("Used no recordings");
    expect(describeAnswerContext({ ...context, routed: false }).summary).toBe("Used 2 recordings");
  });

  it("says what didn't fit, and suggests @", () => {
    const { summary, hint } = describeAnswerContext({ ...context, used: 12, shortened: 2, leftOut: 3 });
    expect(summary).toBe("Used 12 recordings · 2 shortened · 3 left out");
    expect(hint).toContain("@");
  });
});
