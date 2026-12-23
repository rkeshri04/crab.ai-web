import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AIAssistant } from "@/components/recordings/PastRecording/AIAssistant";

const noop = () => {};
const render = (props: object) =>
  renderToStaticMarkup(
    createElement(AIAssistant, { chatHistory: [], aiLoading: false, aiError: null, chatInput: "", setChatInput: noop, handleSend: noop, ...props }),
  );

describe("AIAssistant", () => {
  it("offers a retry, not an empty chat, when the conversation couldn't be read", () => {
    const html = render({ loading: true, loadError: "Couldn't load your conversation.", onReload: noop });
    expect(html).toContain('role="alert"');
    expect(html).toContain("Try again");
    expect(html).not.toContain("No conversation yet");
    // Nothing can be asked until the conversation is known.
    expect(html).toMatch(/<textarea[^>]* disabled=""/);
  });

  it("says that a conversation is empty only when it is", () => {
    const html = render({});
    expect(html).toContain("No conversation yet");
    expect(html).not.toContain("Try again");
  });
});
