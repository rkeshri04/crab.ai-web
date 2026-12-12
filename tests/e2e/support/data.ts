/**
 * Deterministic test fixtures. Seeded by tests/e2e/global-setup.ts on every run.
 *
 * Each user owns its own data so tests can run in parallel:
 *  - read-only users (alice, erin, dana) back the screenshots and must never be mutated;
 *  - every mutating flow has a dedicated user.
 */
export const PASSWORD = "E2e-Password-123";

export const users = {
  /** Rich, read-only data set used for screenshots and navigation checks. */
  alice: { email: "alice@e2e.test", fullName: "Alice Tester" },
  /** No folders, read-only: the "Create a folder first" state. */
  erin: { email: "erin@e2e.test", fullName: "Erin Empty" },
  /** Read-only: folders nested to the limit, and a recording that is in no folder. */
  dana: { email: "dana@e2e.test", fullName: "Dana Deep" },
  /** Builds nested folders. */
  tess: { email: "tess@e2e.test", fullName: "Tess Tree" },
  /** Renames, moves and deletes folders (folder-actions.spec.ts, and on a phone). */
  fern: { email: "fern@e2e.test", fullName: "Fern Filer" },
  /** Deletes, restores and empties Trash (trash.spec.ts). */
  tara: { email: "tara@e2e.test", fullName: "Tara Trash" },
  /** Creates folders. */
  mia: { email: "mia@e2e.test", fullName: "Mia Maker" },
  /** Runs the full live-recording flow. */
  riley: { email: "riley@e2e.test", fullName: "Riley Recorder" },
  /** Exercises what protects a recording in progress (reliability.spec.ts). */
  uma: { email: "uma@e2e.test", fullName: "Uma Uploader" },
  /** Recovers unfinished recordings (recovery.spec.ts). */
  remy: { email: "remy@e2e.test", fullName: "Remy Recovery" },
  /** Starts (but never saves) a live session for the session screenshot, per viewport. */
  sessionDesktop: { email: "session-desktop@e2e.test", fullName: "Sam Session" },
  sessionMobile: { email: "session-mobile@e2e.test", fullName: "Sam Session" },
  /** Asks questions across recordings (chat.spec.ts, and on a phone). */
  chet: { email: "chet@e2e.test", fullName: "Chet Chatter" },
  /** Asks questions across lectures that don't fit one question, so the chat chooses (chat.spec.ts). */
  rory: { email: "rory@e2e.test", fullName: "Rory Router" },
  /** Has used up the day's limits (limits.spec.ts). */
  lena: { email: "lena@e2e.test", fullName: "Lena Limit" },
  /** Uses the Planner (planner.spec.ts). */
  pia: { email: "pia@e2e.test", fullName: "Pia Planner" },
  /** Uses the AI assistant. */
  ava: { email: "ava@e2e.test", fullName: "Ava Asker" },
  /** Changes settings (settings.spec.ts). */
  seth: { email: "seth@e2e.test", fullName: "Seth Settings" },
  /** Downloads the export of their data, read-only (settings.spec.ts). */
  xena: { email: "xena@e2e.test", fullName: "Xena Export" },
  /** Changes and resets the password (passwords.spec.ts). */
  paul: { email: "paul@e2e.test", fullName: "Paul Password" },
  /** Signs out (sign-out revokes the user's sessions, so it gets its own user). */
  otto: { email: "otto@e2e.test", fullName: "Otto Out" },
  /** Signs in and out while checking for CSP violations (also revokes its sessions). */
  cleo: { email: "cleo@e2e.test", fullName: "Cleo Csp" },
  /** Creates a recording and stops at the live session (never saves it). */
  nina: { email: "nina@e2e.test", fullName: "Nina Starter" },
} as const;

export type UserKey = keyof typeof users;

export const ids = {
  alice: {
    lectures: "a1000000-0000-4000-8000-000000000001",
    seminars: "a1000000-0000-4000-8000-000000000002",
    biology: "a2000000-0000-4000-8000-000000000001",
    cells: "a2000000-0000-4000-8000-000000000002",
    ethics: "a2000000-0000-4000-8000-000000000003",
    /** Lectures / Week 1 / Day 1, and the empty Lectures / Week 2. */
    week1: "a1000000-0000-4000-8000-000000000003",
    day1: "a1000000-0000-4000-8000-000000000004",
    week2: "a1000000-0000-4000-8000-000000000005",
    safety: "a2000000-0000-4000-8000-000000000004",
    /** In Trash: the folder Old drafts (with Scraps and a recording), and a recording from Lectures. */
    drafts: "a1000000-0000-4000-8000-000000000006",
    scraps: "a1000000-0000-4000-8000-000000000007",
    outline: "a2000000-0000-4000-8000-000000000005",
    practice: "a2000000-0000-4000-8000-000000000006",
    /** Saved chats: one holding a conversation, and an older one. */
    comparedChat: "a3000000-0000-4000-8000-000000000001",
    topicsChat: "a3000000-0000-4000-8000-000000000002",
  },
  /** School / Biology holds one recording; one in Japanese is in no folder, and one is in Trash. */
  xena: {
    school: "e3000000-0000-4000-8000-000000000001",
    biology: "e3000000-0000-4000-8000-000000000002",
    cells: "e4000000-0000-4000-8000-000000000001",
    japanese: "e4000000-0000-4000-8000-000000000002",
    trashed: "e4000000-0000-4000-8000-000000000003",
  },
  dana: {
    /** One folder inside the next, from level 1 to level 10. */
    chain: Array.from({ length: 10 }, (_, i) => `aa000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`),
    unfiled: "ab000000-0000-4000-8000-000000000001",
  },
  /** Recordings / Physics. */
  riley: { folder: "b1000000-0000-4000-8000-000000000001", physics: "b1000000-0000-4000-8000-000000000004" },
  /** A folder that is never changed; it tells the tests which user is Fern. */
  fern: { anchor: "fe000000-0000-4000-8000-000000000001" },
  /** A folder that is never changed, as for Fern. */
  tara: { anchor: "7a000000-0000-4000-8000-000000000001" },
  uma: { folder: "f1000000-0000-4000-8000-000000000001", longRecording: "f2000000-0000-4000-8000-000000000001" },
  remy: { folder: "f3000000-0000-4000-8000-000000000001" },
  sessionDesktop: { folder: "b1000000-0000-4000-8000-000000000002" },
  sessionMobile: { folder: "b1000000-0000-4000-8000-000000000003" },
  chet: { recording: "ce000000-0000-4000-8000-000000000001" },
  /** A folder that is never changed, as for Fern; lectures are made beside it. */
  rory: { anchor: "70000000-0000-4000-8000-000000000001" },
  lena: { folder: "1e000000-0000-4000-8000-000000000001", recording: "1e000000-0000-4000-8000-000000000002" },
  /** A folder that is never changed, as for Fern; recordings are made inside it. */
  pia: { folder: "9a000000-0000-4000-8000-000000000001" },
  ava: {
    folder: "c1000000-0000-4000-8000-000000000001",
    recording: "c2000000-0000-4000-8000-000000000001",
  },
  /** A folder that is never changed; recordings are made inside it. */
  seth: { folder: "5e000000-0000-4000-8000-000000000001" },
  otto: { folder: "d1000000-0000-4000-8000-000000000001" },
  nina: { folder: "e1000000-0000-4000-8000-000000000001" },
} as const;

export const transcripts = {
  biology: [
    "Welcome to introduction to biology. Today we cover the scientific method and the characteristics of living things.",
    "Living organisms share several properties: organization, metabolism, homeostasis, growth, reproduction and response to stimuli.",
    "For next week, read chapter two on the chemistry of life and complete the practice questions.",
  ],
  cells: ["Cells are the basic unit of life. Prokaryotic cells lack a nucleus, while eukaryotic cells have membrane-bound organelles."],
  ethics: ["This seminar discusses consequentialism versus deontology, with examples from medical ethics."],
  chet: ["Photosynthesis turns light into chemical energy inside the chloroplast."],
  ava: ["The mitochondria is the powerhouse of the cell. ATP is produced through cellular respiration."],
};

/** The name of Dana's folder on `level` (1 to 10): long enough to need truncating. */
export const deepFolderName = (level: number) => `Level ${level} of a very long folder name`;

/** Chunks in Uma's seeded long recording. */
export const LONG_RECORDING_CHUNKS = 1_200;

/** The fixed "now" for every test: 10:00 in New York, so the greeting is "Good morning". */
export const FIXED_NOW = new Date("2026-01-15T10:00:00-05:00");
