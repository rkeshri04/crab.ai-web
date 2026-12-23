import { describe, expect, it } from "vitest";
import { dashboardDataSchema, formatDuration, formatRecordingDate, formatShortDuration, languageBadge, profileFromUser, toRecordingItem, type DashboardRecording } from "@/lib/dashboard";
import { getUserInitials, LANGUAGES } from "@/lib/utils";

const row: DashboardRecording = {
  id: "a2000000-0000-4000-8000-000000000001",
  title: "Intro to Biology",
  created_at: "2026-01-12T19:30:00+00:00",
  duration: 754,
  status: "ready",
  language: "en",
  folder_id: "a1000000-0000-4000-8000-000000000001",
  preview: "Welcome to introduction to biology.",
};

describe("formatDuration", () => {
  it.each([
    [0, "0:00"],
    [5, "0:05"],
    [754, "12:34"],
    [3600, "60:00"],
  ])("%i s → %s", (seconds, expected) => expect(formatDuration(seconds)).toBe(expected));
});

describe("formatShortDuration", () => {
  it.each([
    [0, "0 sec"],
    [39, "39 sec"],
    [60, "1 min"],
    [2152, "36 min"],
    [3599, "1 hr"],
    [3600, "1 hr"],
    [4320, "1 hr 12 min"],
  ])("%i s → %s", (seconds, expected) => expect(formatShortDuration(seconds)).toBe(expected));
});

describe("formatRecordingDate", () => {
  it("is empty until the browser can use the viewer's time zone", () => {
    expect(formatRecordingDate(row.created_at, false)).toEqual({ date: "", time: "" });
  });

  it("uses the en-US date and time format", () => {
    const { date, time } = formatRecordingDate(row.created_at, true);
    expect(date).toMatch(/^\d\d\/\d\d\/\d{4}$/);
    expect(time).toMatch(/^\d\d:\d\d:\d\d [AP]M$/);
  });
});

describe("toRecordingItem", () => {
  it("formats a row for the dashboard", () => {
    expect(toRecordingItem(row, false)).toEqual({
      id: row.id,
      title: "Intro to Biology",
      preview: "Welcome to introduction to biology.",
      date: "",
      time: "",
      duration: "12:34",
      seconds: 754,
      status: "ready",
      language: "English",
      transcript: "Welcome to introduction to biology.",
      folder_id: row.folder_id,
    });
  });

  it("cuts the preview at 120 characters but keeps the full first chunk as the transcript", () => {
    const long = "x".repeat(130);
    const item = toRecordingItem({ ...row, preview: long }, false);
    expect(item.preview).toBe(`${"x".repeat(120)}...`);
    expect(item.transcript).toBe(long);
  });

  it("names the recording's language", () => {
    expect(toRecordingItem({ ...row, language: "es" }, false).language).toBe("Spanish");
  });
});

describe("dashboardDataSchema", () => {
  it("accepts the RPC's shape", () => {
    const folder = { id: "f", name: "Lectures", parent_id: null, created_at: "t", updated_at: "t" };
    expect(dashboardDataSchema.parse({ folders: [folder], recordings: [row] })).toEqual({ folders: [folder], recordings: [row] });
  });

  it("rejects an unknown status instead of passing it through", () => {
    expect(dashboardDataSchema.safeParse({ folders: [], recordings: [{ ...row, status: "deleted" }] }).success).toBe(false);
  });
});

describe("languageBadge", () => {
  it("names every supported language", () => {
    expect(["en", "es", "fr", "de", "ja"].map(languageBadge)).toEqual(["English", "Spanish", "French", "German", "Japanese"]);
    // The list the app offers has no language without a name.
    for (const { code, label } of LANGUAGES) expect(languageBadge(code)).toBe(label);
  });

  it("shows a code it doesn't know as it is", () => {
    expect(languageBadge("xx")).toBe("xx");
  });
});

describe("profileFromUser", () => {
  it("prefers full_name, then name, then the email's local part", () => {
    expect(profileFromUser({ id: "u", user_metadata: { full_name: "Alice Tester", name: "Al" } }).displayName).toBe("Alice Tester");
    expect(profileFromUser({ id: "u", user_metadata: { name: "Al" } }).displayName).toBe("Al");
    expect(profileFromUser({ id: "u", email: "bob@example.com", user_metadata: {} }).displayName).toBe("bob");
    expect(profileFromUser({ id: "u" }).displayName).toBe("User");
  });

  it("puts the name set in the account before the one from sign-in", () => {
    const user = { id: "u", email: "bob@example.com", user_metadata: { full_name: "Alice Tester" } };
    expect(profileFromUser(user, "Ada Lovelace").displayName).toBe("Ada Lovelace");
    expect(profileFromUser(user, "").displayName).toBe("Alice Tester");
    expect(profileFromUser(user, "   ").displayName).toBe("Alice Tester");
    expect(profileFromUser({ id: "u", email: "bob@example.com" }, "").displayName).toBe("bob");
  });

  it("takes the avatar from the Google picture claim", () => {
    expect(profileFromUser({ id: "u", user_metadata: { picture: "https://lh3.googleusercontent.com/a" } }).profilePic).toBe(
      "https://lh3.googleusercontent.com/a",
    );
  });
});

describe("getUserInitials", () => {
  const initials = (displayName: string) => getUserInitials(null, { displayName });

  it("takes the first letter of the first two words", () => {
    expect(initials("ada  king lovelace")).toBe("AK");
    expect(initials("Ada")).toBe("A");
  });

  it("keeps a character of two UTF-16 units whole", () => {
    expect(initials("🦀 Crab")).toBe("🦀C");
  });
});
