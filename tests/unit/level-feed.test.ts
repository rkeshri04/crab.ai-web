import { describe, expect, it, vi } from "vitest";
import { barHeight, createLevelFeed, MIN_BAR } from "@/lib/recording/levelFeed";

describe("barHeight", () => {
  it("rests for silence and fills the wave for a loud voice", () => {
    expect(barHeight(0)).toBe(MIN_BAR);
    expect(barHeight(0.001)).toBe(MIN_BAR);
    expect(barHeight(0.5)).toBe(100);
  });

  it("grows with loudness, showing ordinary speech well above rest", () => {
    expect(barHeight(0.05)).toBeGreaterThan(50);
    expect(barHeight(0.1)).toBeGreaterThan(barHeight(0.05));
  });
});

describe("createLevelFeed", () => {
  it("hands readings to whoever is subscribed", () => {
    const feed = createLevelFeed();
    const listener = vi.fn();
    const unsubscribe = feed.subscribe(listener);
    feed.push(0.1);
    unsubscribe();
    feed.push(0.2);
    expect(listener.mock.calls).toEqual([[0.1]]);
  });
});
