import { createClient } from "@supabase/supabase-js";
import type { Database } from "../../src/lib/supabase/database.types";
import { resolveSupabase } from "./support/env";
import { clearSessions } from "./support/session";
import { deepFolderName, ids, LONG_RECORDING_CHUNKS, PASSWORD, transcripts, users, type UserKey } from "./support/data";

/**
 * Resets and seeds the E2E data set. Runs once per `playwright test`.
 * Uses the LOCAL secret key (bypasses RLS) and is guarded by resolveSupabase(),
 * so it can't touch production.
 */
export default async function globalSetup() {
  const { url, secretKey } = resolveSupabase();
  const admin = createClient<Database>(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  clearSessions();

  // 1. Delete every previous test user (their rows cascade away).
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const stale = data.users.filter((u) => u.email?.endsWith("@e2e.test"));
    for (const u of stale) {
      const { error: delErr } = await admin.auth.admin.deleteUser(u.id);
      if (delErr) throw delErr;
    }
    if (data.users.length < 200) break;
  }

  // 2. Create the fixture users (already email-confirmed).
  const uid = {} as Record<UserKey, string>;
  for (const [key, u] of Object.entries(users) as [UserKey, (typeof users)[UserKey]][]) {
    const { data, error } = await admin.auth.admin.createUser({
      email: u.email,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: { full_name: u.fullName },
    });
    if (error) throw error;
    uid[key] = data.user.id;
  }

  const ok = <T extends { error: unknown }>(res: T) => {
    if (res.error) throw res.error;
    return res;
  };

  // 3. Folders
  ok(
    await admin.from("folders").insert([
      { id: ids.alice.lectures, user_id: uid.alice, name: "Lectures", created_at: "2026-01-10T14:00:00Z" },
      { id: ids.alice.seminars, user_id: uid.alice, name: "Seminars", created_at: "2026-01-11T14:00:00Z" },
      { id: ids.riley.folder, user_id: uid.riley, name: "Recordings", created_at: "2026-01-10T14:00:00Z" },
      { id: ids.sessionDesktop.folder, user_id: uid.sessionDesktop, name: "Recordings", created_at: "2026-01-10T14:00:00Z" },
      { id: ids.sessionMobile.folder, user_id: uid.sessionMobile, name: "Recordings", created_at: "2026-01-10T14:00:00Z" },
      { id: ids.uma.folder, user_id: uid.uma, name: "Reliability", created_at: "2026-01-10T14:00:00Z" },
      { id: ids.remy.folder, user_id: uid.remy, name: "Recovery", created_at: "2026-01-10T14:00:00Z" },
      { id: ids.ava.folder, user_id: uid.ava, name: "Biology", created_at: "2026-01-10T14:00:00Z" },
      { id: ids.seth.folder, user_id: uid.seth, name: "Languages", created_at: "2026-01-10T14:00:00Z" },
      { id: ids.otto.folder, user_id: uid.otto, name: "Misc", created_at: "2026-01-10T14:00:00Z" },
      { id: ids.nina.folder, user_id: uid.nina, name: "Drafts", created_at: "2026-01-10T14:00:00Z" },
      { id: ids.lena.folder, user_id: uid.lena, name: "Limits", created_at: "2026-01-10T14:00:00Z" },
      { id: ids.fern.anchor, user_id: uid.fern, name: "Anchor", created_at: "2026-01-10T14:00:00Z" },
      { id: ids.pia.folder, user_id: uid.pia, name: "Chemistry", created_at: "2026-01-10T14:00:00Z" },
      { id: ids.tara.anchor, user_id: uid.tara, name: "Anchor", created_at: "2026-01-10T14:00:00Z" },
      { id: ids.rory.anchor, user_id: uid.rory, name: "Anchor", created_at: "2026-01-10T14:00:00Z" },
    ]),
  );

  // Nested folders. Inserted level by level: each parent has to exist first.
  const subfolder = (user: UserKey, id: string, parent_id: string | null, name: string) =>
    admin.from("folders").insert({ id, user_id: uid[user], parent_id, name, created_at: "2026-01-11T15:00:00Z" });
  ok(await subfolder("alice", ids.alice.week1, ids.alice.lectures, "Week 1"));
  ok(await subfolder("alice", ids.alice.week2, ids.alice.lectures, "Week 2"));
  ok(await subfolder("alice", ids.alice.day1, ids.alice.week1, "Day 1"));
  ok(await subfolder("riley", ids.riley.physics, ids.riley.folder, "Physics"));
  for (const [i, id] of ids.dana.chain.entries()) {
    ok(await subfolder("dana", id, ids.dana.chain[i - 1] ?? null, deepFolderName(i + 1)));
  }

  // 4. Recordings
  ok(
    await admin.from("recordings").insert([
      { id: ids.alice.biology, user_id: uid.alice, folder_id: ids.alice.lectures, title: "Intro to Biology", language: "en", status: "ready", duration: 754, created_at: "2026-01-12T19:30:00Z" },
      { id: ids.alice.cells, user_id: uid.alice, folder_id: ids.alice.lectures, title: "Cell Structure", language: "es", status: "ready", duration: 1260, created_at: "2026-01-13T20:00:00Z" },
      { id: ids.alice.ethics, user_id: uid.alice, folder_id: ids.alice.seminars, title: "Ethics Seminar", language: "en", status: "ready", duration: 300, created_at: "2026-01-14T21:15:00Z" },
      { id: ids.alice.safety, user_id: uid.alice, folder_id: ids.alice.day1, title: "Lab Safety", language: "en", status: "ready", duration: 200, created_at: "2026-01-11T19:30:00Z" },
      { id: ids.dana.unfiled, user_id: uid.dana, folder_id: null, title: "Unfiled Note", language: "en", status: "ready", duration: 30, created_at: "2026-01-12T19:30:00Z" },
      { id: ids.uma.longRecording, user_id: uid.uma, folder_id: ids.uma.folder, title: "Very Long Lecture", language: "en", status: "ready", duration: 6000, created_at: "2026-01-12T19:30:00Z" },
      { id: ids.chet.recording, user_id: uid.chet, folder_id: null, title: "Photosynthesis", language: "en", status: "ready", duration: 120, created_at: "2026-01-12T19:30:00Z" },
      { id: ids.lena.recording, user_id: uid.lena, folder_id: ids.lena.folder, title: "Last Lecture", language: "en", status: "ready", duration: 60, created_at: "2026-01-12T19:30:00Z" },
      { id: ids.ava.recording, user_id: uid.ava, folder_id: ids.ava.folder, title: "Cell Energy", language: "en", status: "ready", duration: 95, created_at: "2026-01-12T19:30:00Z" },
    ]),
  );

  // Alice's Trash. Filed first and then marked: nothing can be put into a trashed
  // folder. Deleted relative to the real time, so the daily cleanup leaves it.
  ok(await subfolder("alice", ids.alice.drafts, null, "Old drafts"));
  ok(await subfolder("alice", ids.alice.scraps, ids.alice.drafts, "Scraps"));
  ok(
    await admin.from("recordings").insert([
      { id: ids.alice.outline, user_id: uid.alice, folder_id: ids.alice.scraps, title: "Outline", language: "en", status: "ready", duration: 40 },
      { id: ids.alice.practice, user_id: uid.alice, folder_id: ids.alice.lectures, title: "Practice take", language: "en", status: "ready", duration: 15 },
    ]),
  );
  const trashed = (daysAgo: number, entry: string) => ({ deleted_at: new Date(Date.now() - daysAgo * 86_400_000).toISOString(), deleted_with: entry });
  ok(await admin.from("folders").update(trashed(2, ids.alice.drafts)).in("id", [ids.alice.drafts, ids.alice.scraps]));
  ok(await admin.from("recordings").update(trashed(2, ids.alice.drafts)).eq("id", ids.alice.outline));
  ok(await admin.from("recordings").update(trashed(9, ids.alice.practice)).eq("id", ids.alice.practice));

  // 5. Chunks
  const chunkRows = (recordingId: string, texts: string[]) =>
    texts.map((t, i) => ({ recording_id: recordingId, chunk_index: i, transcript: t, start_time: i * 30, end_time: i * 30 + 30 }));
  ok(
    await admin.from("chunks").insert([
      ...chunkRows(ids.alice.biology, transcripts.biology),
      ...chunkRows(ids.alice.cells, transcripts.cells),
      ...chunkRows(ids.alice.ethics, transcripts.ethics),
      ...chunkRows(ids.ava.recording, transcripts.ava),
      ...chunkRows(ids.chet.recording, transcripts.chet),
      ...chunkRows(ids.lena.recording, transcripts.ava),
      // More chunks than one API page returns.
      ...chunkRows(ids.uma.longRecording, Array.from({ length: LONG_RECORDING_CHUNKS }, (_, i) => `part-${i}.`)),
    ]),
  );

  // 6. An existing AI conversation (for the "chat history" screenshot)
  ok(
    await admin.from("ai_conversations").insert({
      recording_id: ids.alice.biology,
      user_id: uid.alice,
      messages: [
        { role: "user", message: "Summarize this transcript" },
        {
          role: "assistant",
          message:
            "### Summary\nAn introduction to biology.\n\n#### Key points\n- The **scientific method**\n- Shared properties of living things\n- Homework: read chapter two",
        },
      ],
    }),
  );

  // 7. Alice's chats across recordings. Dated before FIXED_NOW, so the list reads the same on every run.
  ok(
    await admin.from("chats").insert([
      { id: ids.alice.comparedChat, user_id: uid.alice, title: "Cells and living things compared", updated_at: "2026-01-13T15:00:00Z" },
      { id: ids.alice.topicsChat, user_id: uid.alice, title: "Likely exam topics", updated_at: "2026-01-07T15:00:00Z" },
    ]),
  );
  ok(
    await admin.from("chat_messages").insert([
      {
        chat_id: ids.alice.comparedChat,
        seq: 1,
        role: "user",
        content: "How do these lectures describe cells and living things?",
        mentions: [{ type: "folder", id: ids.alice.lectures, name: "Lectures" }],
      },
      {
        chat_id: ids.alice.comparedChat,
        seq: 2,
        role: "assistant",
        // Rows inserted together need the same columns.
        mentions: [],
        content:
          "### In short\nBoth lectures start from the cell.\n\n- **Living things** share organization, metabolism and growth [2].\n- **Cells** are the basic unit of life; only eukaryotic ones have a nucleus [3].\n\nThe lectures don't cover how cells divide, so this is general knowledge: most body cells divide by mitosis.",
        context: { used: 3, shortened: 1, leftOut: 0, sources: { "1": ids.alice.safety, "2": ids.alice.biology, "3": ids.alice.cells } },
      },
    ]),
  );

  // Xena's data, for the export. Trashed by marking, as above.
  ok(await subfolder("xena", ids.xena.school, null, "School"));
  ok(await subfolder("xena", ids.xena.biology, ids.xena.school, "Biology"));
  ok(
    await admin.from("recordings").insert([
      { id: ids.xena.cells, user_id: uid.xena, folder_id: ids.xena.biology, title: "# Cells", language: "en", status: "ready", duration: 754, created_at: "2026-01-12T19:30:00Z" },
      { id: ids.xena.japanese, user_id: uid.xena, folder_id: null, title: "日本語の授業", language: "ja", status: "ready", duration: 60, created_at: "2026-01-13T19:30:00Z" },
      { id: ids.xena.trashed, user_id: uid.xena, folder_id: null, title: "Thrown away", language: "en", status: "ready", duration: 5, created_at: "2026-01-14T19:30:00Z" },
    ]),
  );
  ok(await admin.from("recordings").update(trashed(1, ids.xena.trashed)).eq("id", ids.xena.trashed));
  ok(
    await admin.from("chunks").insert([
      ...chunkRows(ids.xena.cells, ["Cells are the unit of life."]),
      ...chunkRows(ids.xena.japanese, ["こんにちは。"]),
      ...chunkRows(ids.xena.trashed, ["Never exported."]),
    ]),
  );
  ok(await admin.from("recording_ai").insert({ recording_id: ids.xena.cells, summary: "## Key points\n- Cells divide" }));

  // 8. Alice's Planner: something in every group of the timeline around FIXED_NOW
  // (Thursday 15 January 2026), a suggestion with hints and a proposed date. Two
  // lectures have been checked, so two are left.
  const [lectures, seminars] = [ids.alice.lectures, ids.alice.seminars];
  // Rows inserted together need the same columns.
  const item = (type: string, title: string, due_date: string | null, rest: Partial<Database["public"]["Tables"]["planner_items"]["Insert"]> = {}) => ({
    user_id: uid.alice,
    type,
    title,
    due_date,
    due_time: null,
    date_words: null,
    status: "confirmed",
    done_at: null,
    folder_id: null,
    recording_id: null,
    quote: null,
    proposed: null,
    ...rest,
  });
  ok(
    await admin.from("planner_items").insert([
      item("assignment", "Essay draft", "2026-01-12", { folder_id: seminars }),
      item("assignment", "Lab report", "2026-01-16", { due_time: "17:00", folder_id: lectures }),
      item("exam", "Biology midterm", "2026-01-16", {
        status: "suggested",
        recording_id: ids.alice.biology,
        date_words: "this Friday",
        quote: "the midterm is this Friday",
      }),
      item("prep", "Read chapter two", "2026-01-20", {
        recording_id: ids.alice.biology,
        quote: "For next week, read chapter two on the chemistry of life",
        proposed: {
          due_date: "2026-01-22",
          due_time: null,
          date_words: "next Thursday",
          quote: "chapter two can wait until next Thursday",
          recording_id: ids.alice.cells,
        },
      }),
      item("assignment", "Group presentation", "2026-02-10", { folder_id: seminars }),
      item("quiz", "Quiz on organelles", null, {
        status: "suggested",
        recording_id: ids.alice.cells,
        date_words: "after the break",
        quote: "there will be a quiz on organelles after the break",
      }),
      item("assignment", "Problem set 1", "2026-01-13", { folder_id: lectures, done_at: "2026-01-13T18:00:00Z" }),
    ]),
  );
  ok(
    await admin.from("planner_hints").insert(
      ["The scientific method will be on the midterm.", "Know the properties of living things."].map((text, i) => ({
        user_id: uid.alice,
        recording_id: ids.alice.biology,
        text,
        quote: i === 0 ? "expect the scientific method on the midterm" : "know the properties of living things",
        created_at: `2026-01-12T20:0${i}:00Z`,
      })),
    ),
  );
  ok(
    await admin.from("planner_scans").insert(
      [ids.alice.biology, ids.alice.cells].map((recording_id) => ({
        user_id: uid.alice,
        recording_id,
        text_hash: "seeded",
        finished_at: "2026-01-13T21:00:00Z",
      })),
    ),
  );
}
