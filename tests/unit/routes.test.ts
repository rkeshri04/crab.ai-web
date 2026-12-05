import { describe, expect, it } from "vitest";
import { folderHref, folderIdFromPath, isDashboardPath, recordingHref, recordingIdFromPath } from "@/lib/routes";

const id = "a1000000-0000-4000-8000-000000000001";

describe("routes", () => {
  it("links to folders and recordings; the top level is the dashboard", () => {
    expect(folderHref(id)).toBe(`/f/${id}`);
    expect(folderHref(null)).toBe("/");
    expect(recordingHref(id)).toBe(`/r/${id}`);
  });

  it("reads the id back from a path", () => {
    expect(folderIdFromPath(`/f/${id}`)).toBe(id);
    expect(folderIdFromPath(`/f/${id}/`)).toBe(id);
    expect(recordingIdFromPath(`/r/${id}`)).toBe(id);
    for (const path of ["/", "/f", "/f/", `/r/${id}`, `/f/${id}/more`, "/settings"]) expect(folderIdFromPath(path)).toBeNull();
  });

  it("knows which pages show the dashboard", () => {
    expect(isDashboardPath("/")).toBe(true);
    expect(isDashboardPath(`/f/${id}`)).toBe(true);
    for (const path of [`/r/${id}`, "/recording", "/settings"]) expect(isDashboardPath(path)).toBe(false);
  });
});
