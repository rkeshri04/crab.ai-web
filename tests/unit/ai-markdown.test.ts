import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AiMarkdown } from "@/components/chat/AiMarkdown";
import { safeLink } from "@/lib/safe-link";

const render = (markdown: string) => renderToStaticMarkup(createElement(AiMarkdown, null, markdown));

describe("safeLink", () => {
  it("allows only https", () => {
    expect(safeLink("https://example.com/a?b=1")).toBe("https://example.com/a?b=1");
    for (const href of [undefined, "", "http://example.com", "javascript:alert(1)", "data:text/html,x", "/r/123", "//example.com"]) {
      expect(safeLink(href)).toBeNull();
    }
  });
});

describe("AiMarkdown", () => {
  it("never loads an image", () => {
    const html = render("![the chart](https://evil.example/?d=secret) and ![ref][1]\n\n[1]: https://evil.example/x.png");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("evil.example");
    expect(html).toContain("the chart");
  });

  it("doesn't run raw HTML", () => {
    const html = render('<img src="https://evil.example/x.png"> <script>alert(1)</script>');
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<script");
  });

  it("shows where a link goes and opens it without an opener", () => {
    const html = render("[the syllabus](https://example.com/syllabus)");
    expect(html).toContain('href="https://example.com/syllabus"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain("(https://example.com/syllabus)");
  });

  it("doesn't repeat an address that is the link's text, unless it only looks like it", () => {
    expect(render("<https://example.com/a>")).not.toContain("(https://example.com/a)");
    // A look-alike domain shows in its real form.
    expect(render("<https://аpple.com>")).toContain("(https://xn--");
  });

  it("keeps only the text of other links", () => {
    for (const href of ["javascript:alert(1)", "http://example.com", "/trash"]) {
      expect(render(`[click](${href})`)).toBe("<p><span>click</span></p>");
    }
  });
});
