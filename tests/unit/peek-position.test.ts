import { describe, expect, it } from "vitest";
import { placePeek } from "@/lib/chat/peek-position";

const DESKTOP = { width: 1440, height: 900 };
const line = (top: number, left = 500) => ({ left, top, bottom: top + 20 });

describe("placePeek", () => {
  it("goes under its citation when there is room", () => {
    expect(placePeek(line(100), DESKTOP)).toEqual({ left: 500, width: 448, maxHeight: 384, top: 126, bottom: null });
  });

  it("goes above it near the bottom, held by its lower edge", () => {
    expect(placePeek(line(800), DESKTOP)).toEqual({ left: 500, width: 448, maxHeight: 384, top: null, bottom: 106 });
  });

  it("takes the larger side, no taller than its room, when neither has enough", () => {
    expect(placePeek(line(200), { width: 1440, height: 500 })).toMatchObject({ top: 226, maxHeight: 266 });
    expect(placePeek(line(300), { width: 1440, height: 500 })).toMatchObject({ bottom: 206, maxHeight: 286 });
  });

  it("stays inside the window at every width, height and place", () => {
    for (const width of [320, 390, 768, 1440]) {
      for (const height of [150, 320, 844]) {
        for (const top of [-500, 0, height / 2, height, height + 500]) {
          for (const left of [-50, 0, width - 10]) {
            const box = placePeek(line(top, left), { width, height });
            expect(box.left).toBeGreaterThanOrEqual(8);
            expect(box.left + box.width).toBeLessThanOrEqual(width - 8);
            expect((box.top ?? box.bottom)!).toBeGreaterThanOrEqual(8);
            expect((box.top ?? box.bottom)! + box.maxHeight).toBeLessThanOrEqual(height - 8);
          }
        }
      }
    }
  });
});
