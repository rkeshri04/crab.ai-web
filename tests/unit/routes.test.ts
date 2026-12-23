import { describe, expect, it } from "vitest";
import { chatHref, chatIdFromPath, folderHref, folderIdFromPath, isDashboardPath, momentFromParam, plannerItemHref, recordingHref, recordingIdFromPath } from "@/lib/routes";

const id = "a1000000-0000-4000-8000-000000000001";

describe("routes", () => {
  it("opens one Planner item", () => {
    expect(plannerItemHref("a&b")).toBe("/planner?item=a%26b");
  });

  it("links to folders and recordings; the top level is the dashboard", () => {
    expect(folderHref(id)).toBe(`/f/${id}`);
    expect(folderHref(null)).toBe("/");
    expect(recordingHref(id)).toBe(`/r/${id}`);
  });

  it("links to a moment of a recording and reads it back", () => {
    expect(recordingHref(id, 754)).toBe(`/r/${id}?t=754`);
    expect(recordingHref(id, 0)).toBe(`/r/${id}?t=0`);
    expect(momentFromParam("754")).toBe(754);
    expect(momentFromParam("0")).toBe(0);
    for (const t of [undefined, "", "-5", "1.5", "12:34", "1e3", " 5", "999999", ["5", "6"]]) expect(momentFromParam(t)).toBeNull();
  });

  it("reads the id back from a path", () => {
    expect(folderIdFromPath(`/f/${id}`)).toBe(id);
    expect(folderIdFromPath(`/f/${id}/`)).toBe(id);
    expect(recordingIdFromPath(`/r/${id}`)).toBe(id);
    for (const path of ["/", "/f", "/f/", `/r/${id}`, `/f/${id}/more`, "/settings"]) expect(folderIdFromPath(path)).toBeNull();
  });

  it("links to saved chats and reads their ids back", () => {
    expect(chatHref(id)).toBe(`/c/${id}`);
    expect(chatIdFromPath(`/c/${id}`)).toBe(id);
    for (const path of ["/chat", "/c", `/r/${id}`]) expect(chatIdFromPath(path)).toBeNull();
  });

  it("knows which pages show the dashboard", () => {
    expect(isDashboardPath("/")).toBe(true);
    expect(isDashboardPath(`/f/${id}`)).toBe(true);
    for (const path of [`/r/${id}`, "/recording", "/settings"]) expect(isDashboardPath(path)).toBe(false);
  });
});
