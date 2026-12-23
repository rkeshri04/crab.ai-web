import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_THEME, THEMES } from "@/lib/theme";

const read = (file: string) => readFileSync(path.resolve(import.meta.dirname, "../../src/app", file), "utf8");
const globals = read("globals.css");
const themes = read("themes.css");

type Tokens = Map<string, string>;

/** The tokens set by the rule with this selector, which starts a line. */
function tokens(css: string, selector: string): Tokens {
  const start = css.split("\n").findIndex((line) => line.trim() === `${selector} {`);
  if (start < 0) throw new Error(`No rule for ${selector}`);
  const body = css.split("\n").slice(start + 1).join("\n").split("}")[0];
  return new Map([...body.matchAll(/--([\w-]+): ([^;]+);/g)].map(([, name, value]) => [name, value]));
}

const crabLight = tokens(globals, ".light");
const crabDark = tokens(globals, ".dark");
const crab = [
  { name: "crab light", own: crabLight },
  { name: "crab dark", own: crabDark },
];
/** Not colours, so the same in every theme. */
const SHARED = ["radius"];
const derived = tokens(themes, "[data-theme]");
const added = THEMES.filter((theme) => theme !== DEFAULT_THEME).flatMap((theme) => [
  { name: `${theme} light`, own: tokens(themes, `[data-theme="${theme}"]`) },
  { name: `${theme} dark`, own: tokens(themes, `.dark[data-theme="${theme}"]`) },
]);

/** A token as red, green and blue, 0 to 1. */
function color(from: Tokens, token: string): number[] {
  const value = from.get(token) ?? "";
  const reference = value.match(/^var\(--([\w-]+)\)$/);
  if (reference) return color(from, reference[1]);
  const parts = value.match(/^([\d.]+) ([\d.]+)% ([\d.]+)%$/);
  if (!parts) throw new Error(`--${token} is not a colour: "${value}"`);
  const [h, s, l] = [Number(parts[1]), Number(parts[2]) / 100, Number(parts[3]) / 100];
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [channel(0), channel(8), channel(4)];
}

function luminance(from: Tokens, token: string) {
  const [r, g, b] = color(from, token).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(from: Tokens, a: string, b: string) {
  const [low, high] = [luminance(from, a), luminance(from, b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

describe("every theme is complete", () => {
  it("Crab's dark half borrows no colour from its light half", () => {
    expect([...crabLight.keys()].filter((token) => !crabDark.has(token) && !SHARED.includes(token))).toEqual([]);
  });

  it.each(added)("$name sets every colour that isn't derived", ({ own }) => {
    const missing = [...crabLight.keys()].filter((token) => !own.has(token) && !derived.has(token) && !SHARED.includes(token));
    expect(missing).toEqual([]);
  });
});

describe("dark layers", () => {
  it("uses #101215 for Crab's page", () => {
    expect(color(crabDark, "background").map((v) => Math.round(v * 255))).toEqual([0x10, 0x12, 0x15]);
  });

  const rising = (own: Tokens, layers: string[]) => {
    const values = layers.map((token) => luminance(own, token));
    expect(values).toEqual([...new Set(values)].sort((a, b) => a - b));
  };

  it("Crab sinks cards and dialogs into the page, and marks them with lighter borders", () => {
    rising(crabDark, ["card", "popover", "background", "muted", "border", "input"]);
  });

  it.each([...added.filter(({ name }) => name.endsWith("dark"))])(
    "$name makes each layer lighter than the one under it",
    ({ own }) => {
      rising(own, ["background", "card", "popover", "muted", "border", "input"]);
    },
  );
});

// 4.5:1 is what WCAG AA asks of normal text.
describe.each([...crab, ...added.map(({ name, own }) => ({ name, own: new Map([...derived, ...own]) }))])(
  "text in $name",
  ({ own }) => {
    const surfaces = ["background", "card", "popover", "muted", "sidebar-background", "sidebar-accent"];
    const texts = ["foreground", "muted-foreground", "primary-text", "destructive-text"];
    it.each(texts.flatMap((text) => surfaces.map((surface) => [text, surface])))("%s is readable on %s", (text, surface) => {
      expect(contrast(own, text, surface)).toBeGreaterThanOrEqual(4.5);
    });

    it.each([
      ["primary-foreground", "primary"],
      ["destructive-foreground", "destructive"],
      ["accent-foreground", "accent"],
      ["success", "card"],
      ["sidebar-accent-foreground", "sidebar-accent"],
    ])("%s is readable on %s", (text, surface) => {
      expect(contrast(own, text, surface)).toBeGreaterThanOrEqual(4.5);
    });
  },
);
