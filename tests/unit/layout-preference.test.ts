import { describe, expect, it } from "vitest";
import { clampWidth, DEFAULT_LAYOUT, LAYOUT_COOKIE, layoutCookie, panelLimits, parseLayout, serializeLayout } from "@/lib/layout-preference";

describe("parseLayout", () => {
  it("reads back what was written", () => {
    const layout = { panelOpen: true, panelWidth: 512 };
    expect(parseLayout(serializeLayout(layout))).toEqual(layout);
  });

  it.each([undefined, "", "not a layout", "%%%", "{}"])("gives the defaults for %j", (value) => {
    expect(parseLayout(value)).toEqual(DEFAULT_LAYOUT);
  });

  it.each(["319", "10001", "-400", "400.5", "wide", ""])("replaces the width %j and keeps the rest", (width) => {
    expect(parseLayout(`panelOpen=1&panelWidth=${width}`)).toEqual({ panelOpen: true, panelWidth: DEFAULT_LAYOUT.panelWidth });
  });

  it("is closed unless it says open", () => {
    expect(parseLayout("panelOpen=yes&panelWidth=400")).toEqual({ panelOpen: false, panelWidth: 400 });
  });
});

describe("panel widths", () => {
  it("leaves the transcript's side 400px", () => {
    expect(panelLimits(1152)).toEqual({ min: 320, max: 752 });
  });

  it("never goes below the smallest width, however small the area", () => {
    expect(panelLimits(720)).toEqual({ min: 320, max: 320 });
    expect(panelLimits(500)).toEqual({ min: 320, max: 320 });
  });

  it("keeps a width within its limits", () => {
    const limits = { min: 320, max: 600 };
    expect(clampWidth(100, limits)).toBe(320);
    expect(clampWidth(900, limits)).toBe(600);
    expect(clampWidth(450.6, limits)).toBe(451);
  });
});

describe("layoutCookie", () => {
  it("is a long-lived cookie for the whole app that holds only the layout", () => {
    expect(layoutCookie({ panelOpen: false, panelWidth: 380 })).toBe(
      `${LAYOUT_COOKIE}=panelOpen=0&panelWidth=380; Path=/; Max-Age=31536000; SameSite=Lax`,
    );
  });
});
