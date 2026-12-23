import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AiMarkdown } from "@/components/chat/AiMarkdown";
import { TranscriptPeekContext } from "@/context/TranscriptPeekContext";
import { describeAnswerContext } from "@/lib/chat/chats";
import { citationsOf } from "@/lib/chat/citations";

const context = { used: 2, shortened: 0, leftOut: 0, sources: { "1": "first", "2": "second", "3": "deleted" } };
const lectures = new Map([
  ["first", { title: "Lecture one", seconds: 600 }],
  ["second", { title: "Lecture two", seconds: 4_800 }],
]);
const citations = citationsOf(context, (id) => lectures.get(id));

const answer = (markdown: string) => createElement(AiMarkdown, { citations, citationIds: "answer" } as ComponentProps<typeof AiMarkdown>, markdown);
const render = (markdown: string) => renderToStaticMarkup(answer(markdown));
const named = (html: string) => [...html.matchAll(/<span class="[^"]*truncate[^"]*">([^<]*)<\/span>/g)].map((m) => m[1]);
const words = (html: string) => html.replace(/<[^>]*>/g, "");

describe("citationsOf", () => {
  it("names only the recordings that still exist", () => {
    expect([...citations]).toEqual([
      [1, { recordingId: "first", title: "Lecture one", seconds: 600 }],
      [2, { recordingId: "second", title: "Lecture two", seconds: 4_800 }],
    ]);
    expect(citationsOf(null, () => ({ title: "x", seconds: 1 })).size).toBe(0);
  });
});

describe("citations in an answer", () => {
  it("shows the name of the recording in place of its number", () => {
    const html = render("Plants make sugar [1].");
    expect(named(html)).toEqual(["Lecture one"]);
    expect(words(html)).toBe("Plants make sugar Lecture one.");
  });

  it("keeps names that come together apart", () => {
    expect(words(render("Both say so [1][2]."))).toBe("Both say so Lecture one Lecture two.");
    expect(words(render("Both say so [1, 2]."))).toBe("Both say so Lecture one Lecture two.");
    expect(named(render("- **Bold [2]** item"))).toEqual(["Lecture two"]);
  });

  it("names a lecture once when it is cited several times in a row", () => {
    expect(words(render("So [1][1] [1] it goes."))).toBe("So Lecture one it goes.");
    expect(words(render("So [1, 1, 2]."))).toBe("So Lecture one Lecture two.");
    expect(named(render("[1][2][1]"))).toEqual(["Lecture one", "Lecture two", "Lecture one"]);
    expect(named(render("First [1], then [1]."))).toEqual(["Lecture one", "Lecture one"]);
    expect(words(render("Not the same [1][3][1]."))).toBe("Not the same Lecture one[3]Lecture one.");
  });

  it("leaves numbers it has no recording for as text", () => {
    const html = render("See [3], [99] and [2, 3].");
    expect(named(html)).toEqual(["Lecture two"]);
    expect(words(html)).toBe("See [3], [99] and Lecture two[3].");
  });

  it("leaves code alone", () => {
    expect(named(render("`a[1]`\n\n```\nb[2]\n```"))).toEqual([]);
  });

  it("never takes a citation from the model's own links or HTML", () => {
    // An address defined for the number is ignored.
    const defined = render("See [1].\n\n[1]: https://evil.example/x");
    expect(named(defined)).toEqual(["Lecture one"]);
    expect(defined).not.toContain("evil.example");
    // A written link stays what it is, and a link into the app stays refused.
    expect(render("[1](https://evil.example/x)")).toContain('href="https://evil.example/x"');
    expect(render("[2](/r/other)")).not.toContain("href");
    expect(render('<cite data-recording="other">[9]</cite>')).not.toMatch(/<(cite|span|button)/);
  });

  it("names nothing without sources", () => {
    expect(renderToStaticMarkup(createElement(AiMarkdown, null, "See [1]."))).toBe("<p>See [1].</p>");
  });
});

describe("times in citations", () => {
  const shown = (markdown: string) => words(render(markdown));

  it("follow the lecture's name", () => {
    expect(shown("Cells grow [2 @ 12:34].")).toBe("Cells grow Lecture two · 12:34.");
    expect(shown("Late [2 @ 75:10], early [1 @ 0:05].")).toBe("Late Lecture two · 75:10, early Lecture one · 0:05.");
    expect(shown("Written [2@12:34] or [ 2 @12:34 ].")).toBe("Written Lecture two · 12:34 or Lecture two · 12:34.");
    expect(shown("- **Bold [2 @ 0:31]** item")).toContain("Bold Lecture two · 0:31 item");
  });

  it("can share brackets with other times and lectures", () => {
    expect(shown("[2 @ 12:34, 15:02]")).toBe("Lecture two · 12:34 15:02");
    expect(shown("[1 @ 0:31, 2 @ 12:34]")).toBe("Lecture one · 0:31 Lecture two · 12:34");
    expect(shown("[1, 2 @ 12:34]")).toBe("Lecture one Lecture two · 12:34");
    expect(shown("[2 @ 12:34, 1]")).toBe("Lecture two · 12:34 Lecture one");
  });

  it("show the name once when they come directly after each other", () => {
    expect(shown("[2 @ 12:34][2 @ 15:02] [2 @ 20:00]")).toBe("Lecture two · 12:34 15:02 20:00");
    expect(shown("[2][2 @ 12:34]")).toBe("Lecture two 12:34");
    expect(shown("[2 @ 12:34][2 @ 12:34][2].")).toBe("Lecture two · 12:34.");
    expect(shown("[2 @ 12:34][1 @ 0:31][2 @ 12:34]")).toBe("Lecture two · 12:34 Lecture one · 0:31 Lecture two · 12:34");
  });

  it("are dropped when they can't be right, which leaves the name", () => {
    expect(shown("[1 @ 10:00] and [1 @ 10:01].")).toBe("Lecture one · 10:00 and Lecture one.");
    for (const time of ["12:75", "1:15:10", ":00", "12:3", "", "the start"]) expect(shown(`So [2 @ ${time}].`)).toBe("So Lecture two.");
    expect(shown("From [2 @ 12:34-15:02].")).toBe("From Lecture two · 12:34.");
  });

  it("go with a lecture that can't be named", () => {
    expect(shown("See [3 @ 12:34].")).toBe("See [3].");
    expect(shown("See [3 @ 12:34, 15:02].")).toBe("See [3].");
    expect(shown("See [3 @ 12:34, 2 @ 0:31].")).toBe("See [3]Lecture two · 0:31.");
    const none = createElement(AiMarkdown, { citations: citationsOf(null, () => undefined) } as ComponentProps<typeof AiMarkdown>, "See [2 @ 12:34] and [1, 3].");
    expect(renderToStaticMarkup(none)).toBe("<p>See [2] and [1, 3].</p>");
  });

  it("never show as they are written while they arrive, or when the answer stops there", () => {
    const whole = "Cells grow [2 @ 12:34, 1 @ 0:31]";
    for (let end = whole.indexOf("@"); end <= whole.length; end++) {
      const text = shown(whole.slice(0, end));
      expect(text).toMatch(/^Cells grow (\[2|Lecture two)/);
      expect(text).not.toContain("@");
    }
    // The next number may be missing digits.
    expect(shown("Cells grow [2 @ 12:34, 1")).toBe("Cells grow Lecture two · 12:34");
    // Unfinished brackets don't swallow what follows them.
    expect(shown("At [2 @ 12:34 we see it")).toContain("we see it");
  });

  it("leave code, bare times and the model's addresses alone", () => {
    expect(render("`[2 @ 12:34]`")).toContain("<code>[2 @ 12:34]</code>");
    expect(shown("At [12:34].")).toBe("At [12:34].");
    const defined = render("See [2 @ 12:34] and [3 @ 0:31].\n\n[2 @ 12:34]: https://evil.example/x\n[3 @ 0:31]: https://evil.example/y");
    expect(words(defined)).toBe("See Lecture two · 12:34 and [3].");
    expect(defined).not.toContain("evil.example");
  });
});

describe("citations that open the transcript", () => {
  const peek = { openId: "answer-1", preview: () => {}, cancelPreview: () => {}, toggle: () => {} };
  const buttons = (markdown: string) =>
    (renderToStaticMarkup(createElement(TranscriptPeekContext.Provider, { value: peek }, answer(markdown))).match(/<button.*?<\/button>/g) ?? []).map((button) =>
      button.replace(/<\/?span[^>]*>|<\/button>/g, ""),
    );

  it("say the lecture and the time, also where only the time shows", () => {
    const [first, second, untimed] = buttons("[2 @ 12:34][2 @ 15:02] and [1]");
    expect(first).toMatch(/aria-label="Lecture two · 12:34".*>Lecture two · 12:34$/);
    expect(second).toMatch(/aria-label="Lecture two · 15:02".*>15:02$/);
    expect(untimed).not.toContain("aria-label");
  });

  it("are buttons that say whether their box is open", () => {
    const [first, second] = buttons("One [1], two [2].");
    expect(first).toMatch(/id="answer-0".*aria-expanded="false".*>Lecture one$/);
    expect(second).toMatch(/id="answer-1".*aria-expanded="true".*>Lecture two$/);
  });

  it("keep their ids while more of the answer arrives", () => {
    const ids = (markdown: string) => buttons(markdown).map((button) => /id="([^"]*)"/.exec(button)![1]);
    const whole = "One [1] and **two [2]** and [1].\n\n- three [2]";
    expect(ids(whole)).toEqual(["answer-0", "answer-1", "answer-2", "answer-3"]);
    expect(ids(whole.slice(0, whole.indexOf("** and")))).toEqual(["answer-0", "answer-1"]);
    expect(ids("One [1 @ 0:05] and [2 @ 12")).toEqual(["answer-0", "answer-1"]);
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
