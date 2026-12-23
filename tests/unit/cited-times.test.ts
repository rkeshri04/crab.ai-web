import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AiMarkdown } from "@/components/chat/AiMarkdown";
import { MomentsContext } from "@/context/MomentsContext";

/** The times an answer in a recording's chat cites. The recording is 80 minutes long. */

const answer = (markdown: string, props = {}) => createElement(AiMarkdown, props as ComponentProps<typeof AiMarkdown>, markdown);
const render = (markdown: string) =>
  renderToStaticMarkup(createElement(MomentsContext.Provider, { value: { endSeconds: 4_800, goTo: () => {} } }, answer(markdown)));
const links = (html: string) => [...html.matchAll(/<button[^>]*aria-label="Go to ([^"]*)"[^>]*>([^<]*)<\/button>/g)].map(([, label, text]) => [label, text]);
const times = (markdown: string) => links(render(markdown)).map(([label]) => label);
const words = (html: string) => html.replace(/<[^>]*>/g, "");

describe("times in an answer", () => {
  it("become buttons that say where they go", () => {
    const html = render("Cells divide [0:05]. They grow [75:10].");
    expect(links(html)).toEqual([
      ["0:05", "0:05"],
      ["75:10", "75:10"],
    ]);
    expect(words(html)).toBe("Cells divide 0:05. They grow 75:10.");
  });

  it("are read one after the other, together, and inside other text", () => {
    expect(times("Both [0:31][12:34].")).toEqual(["0:31", "12:34"]);
    expect(times("Both [0:31, 12:34].")).toEqual(["0:31", "12:34"]);
    expect(times("- **Bold [0:31]** item")).toEqual(["0:31"]);
  });

  it("stay text past the end of the recording", () => {
    expect(times("[80:00]")).toEqual(["80:00"]);
    const html = render("So [80:01] and [0:31, 99:00].");
    expect(links(html)).toEqual([["0:31", "0:31"]]);
    expect(words(html)).toBe("So [80:01] and 0:31[99:00].");
  });

  it("stay text when they aren't written as times", () => {
    for (const text of ["12:34", "[12:3]", "[12:75]", "[1:15:10]", "[:00]", "[12]", "(12:34)"]) expect(render(text)).toBe(`<p>${text}</p>`);
  });

  it("stay text while half written", () => {
    const whole = "Cells divide [12:34]";
    for (let end = whole.indexOf("["); end < whole.length; end++) expect(times(whole.slice(0, end))).toEqual([]);
    expect(times(whole)).toEqual(["12:34"]);
  });

  it("leave code and the model's links and HTML alone", () => {
    expect(times("`[0:31]`\n\n```\n[0:31]\n```")).toEqual([]);
    const link = render("[0:31](https://example.com/a)");
    expect(links(link)).toEqual([]);
    expect(link).toContain('href="https://example.com/a"');
    expect(render('<time data-seconds="5">x</time>')).not.toMatch(/<(time|button)/);
    // An address defined for a time is ignored.
    const defined = render("See [0:31].\n\n[0:31]: https://evil.example/x");
    expect(links(defined)).toEqual([["0:31", "0:31"]]);
    expect(defined).not.toContain("evil.example");
  });

  it("are left alone where they lead nowhere", () => {
    expect(renderToStaticMarkup(answer("See [0:31]."))).toBe("<p>See [0:31].</p>");
    const citations = new Map([[1, { recordingId: "first", title: "Lecture one" }]]);
    expect(words(renderToStaticMarkup(answer("See [1] [0:31].", { citations })))).toBe("See Lecture one [0:31].");
  });
});
