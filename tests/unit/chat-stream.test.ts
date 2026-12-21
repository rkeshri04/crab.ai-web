import { describe, expect, it } from "vitest";
import { chatStreamHeaderLine, parseChatStream } from "@/lib/chat/chat-stream";
import { AI_STREAM_ERROR_MARKER } from "@/lib/validation";

const header = {
  token: "a1000000-0000-4000-8000-000000000001",
  context: { used: 1, shortened: 0, leftOut: 0, sources: { "1": "b2000000-0000-4000-8000-000000000002" } },
};
const line = chatStreamHeaderLine(header);

describe("parseChatStream", () => {
  it("waits for the whole first line", () => {
    expect(parseChatStream("")).toEqual({ header: null, text: "", error: null });
    expect(parseChatStream(line.slice(0, -1))).toEqual({ header: null, text: "", error: null });
  });

  it("separates the header from the answer, keeping the answer's own line breaks", () => {
    expect(parseChatStream(line)).toEqual({ header, text: "", error: null });
    expect(parseChatStream(`${line}one\n\ntwo`)).toEqual({ header, text: "one\n\ntwo", error: null });
  });

  it("separates a late error from the text before it", () => {
    expect(parseChatStream(`${line}half${AI_STREAM_ERROR_MARKER}Interrupted.`)).toEqual({ header, text: "half", error: "Interrupted." });
  });

  it("refuses a stream that doesn't start with a header", () => {
    expect(() => parseChatStream("Hello\nworld")).toThrow();
    expect(() => parseChatStream('{"token":"x"}\n')).toThrow();
  });
});
