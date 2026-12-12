import { expect, test, type Page } from "@playwright/test";
import { indexRequests, login, stubChatAi, stubIndexAi, stubVector } from "./support/app";
import { arrange, choose, heading, main, sidebarOf } from "./support/arrange";
import { ids, transcripts } from "./support/data";
import { adminClient } from "./support/recording";

// The AI stub is one shared server process, so these run one at a time.
test.describe.configure({ mode: "serial" });

const chet = () => arrange(ids.chet.recording, "recordings");

const composer = (page: Page) => main(page).getByRole("textbox", { name: "Message" });
const conversation = (page: Page) => main(page).getByRole("log", { name: "Conversation" });
const recent = (page: Page) => main(page).getByRole("region", { name: "Recent chats" });
const menu = (page: Page) => main(page).getByRole("listbox", { name: "Folders and recordings" });
const option = (page: Page, name: string) => menu(page).getByRole("option", { name });
const chips = (page: Page) => main(page).getByRole("list", { name: "Mentioned" }).getByRole("listitem");
const atButton = (page: Page) => main(page).getByRole("button", { name: "Mention a folder or recording" });

/** A folder holding a lecture and, in a subfolder, another; plus one lecture outside it. */
async function course() {
  const data = await chet();
  const folder = data.named("Course");
  const folderId = await data.folder(folder);
  const weekId = await data.folder(data.named("Week"), folderId);
  const lecture = async (name: string, parent: string | null, text: string) => {
    const title = data.named(name);
    const id = await data.recording(title, parent);
    await data.transcript(id, text);
    return { id, title, text };
  };
  return {
    data,
    folder,
    top: await lecture("Top lecture", folderId, "Enzymes speed up reactions."),
    nested: await lecture("Nested lecture", weekId, "Osmosis moves water across membranes."),
    outside: await lecture("Outside lecture", null, "Medieval trade routes crossed deserts."),
  };
}

async function ask(page: Page, question: string) {
  await composer(page).fill(question);
  await composer(page).press("Enter");
}

test("a first question starts a saved chat, which keeps its history and takes follow-ups", async ({ page }) => {
  const data = await chet();
  const earlier = data.named("An earlier chat");
  await data.chat(earlier);
  const ai = await stubChatAi({ reply: "Plants make **sugar** from light." });
  await login(page, "chet");

  await sidebarOf(page).getByRole("button", { name: "Chat", exact: true }).click();
  await expect(heading(page, "What do you want to know?")).toBeVisible();
  await expect(main(page).getByText("Using: all recordings")).toBeVisible();
  await expect(recent(page).getByRole("link", { name: earlier })).toBeVisible();

  const question = data.named("What do plants do?");
  // Shift+Enter adds a line instead of sending.
  await composer(page).fill(question);
  await composer(page).press("Shift+Enter");
  await expect(composer(page)).toHaveValue(`${question}\n`);
  await composer(page).press("Enter");

  await expect(page).toHaveURL(/\/c\/[0-9a-f-]{36}$/);
  await expect(heading(page, question)).toBeVisible();
  await expect(conversation(page).getByText("Plants make sugar from light.")).toBeVisible();
  await expect(recent(page)).toHaveCount(0);
  await expect(composer(page)).toHaveValue("");
  await expect(composer(page)).toBeFocused();
  await expect(sidebarOf(page).getByRole("button", { name: question, exact: true })).toHaveAttribute("aria-current", "page");

  const [first] = await ai.requests();
  expect(first.message).toBe(question);
  expect(first.history).toHaveLength(0);
  expect(first.sources.map((s) => s.text).join()).toContain(transcripts.chet[0]);

  await page.reload();
  await expect(conversation(page).getByText(question)).toBeVisible();
  await expect(conversation(page).getByText("Plants make sugar from light.")).toBeVisible();

  await ask(page, "And at night?");
  await expect(conversation(page).getByText("Plants make sugar from light.")).toHaveCount(2);
  expect((await ai.requests()).at(-1)!.history).toHaveLength(2);

  // Back to /chat, where it is now listed first.
  await sidebarOf(page).getByRole("button", { name: "All chats" }).click();
  await expect(recent(page).getByRole("link").first()).toContainText(question);
});

test("Stop keeps what had arrived", async ({ page }) => {
  const data = await chet();
  const ai = await stubChatAi({ reply: "First half. Second half.", hold: true });
  await login(page, "chet");
  await page.goto("/chat");

  await ask(page, data.named("Tell me slowly"));
  await expect(main(page).getByText("First half.")).toBeVisible();
  await main(page).getByRole("button", { name: "Stop" }).click();
  await expect(conversation(page).getByText("Stopped before the end.")).toBeVisible();
  await expect(main(page).getByRole("button", { name: "Send" })).toBeVisible();
  await expect(composer(page)).toBeFocused();
  await ai.release();

  await page.reload();
  await expect(conversation(page).getByText("First half.")).toBeVisible();
  await expect(conversation(page).getByText("Stopped before the end.")).toBeVisible();
  await expect(main(page).getByText("Second half.")).toHaveCount(0);
});

test("a failed answer leaves the question, which can be retried", async ({ page }) => {
  const data = await chet();
  await stubChatAi({ status: 500 });
  await login(page, "chet");
  await page.goto("/chat");

  const question = data.named("Will this work?");
  await ask(page, question);
  await expect(main(page).getByRole("alert")).toContainText("AI service error");
  await expect(conversation(page).getByText(question)).toBeVisible();

  await stubChatAi({ reply: "It works now." });
  await main(page).getByRole("button", { name: "Retry" }).click();
  await expect(conversation(page).getByText("It works now.")).toBeVisible();
  await expect(main(page).getByRole("button", { name: "Retry" })).toHaveCount(0);
});

test("an answer keeps arriving after the page is left", async ({ page }) => {
  const data = await chet();
  const ai = await stubChatAi({ reply: "Started here. Finished elsewhere.", hold: true });
  await login(page, "chet");
  await page.goto("/chat");

  const question = data.named("Keep going");
  await ask(page, question);
  await expect(main(page).getByText("Started here.")).toBeVisible();
  await sidebarOf(page).getByRole("button", { name: "Dashboard" }).click();
  await expect(page).toHaveURL("/");

  await ai.release();
  await sidebarOf(page).getByRole("button", { name: question, exact: true }).click();
  await expect(conversation(page).getByText("Started here. Finished elsewhere.")).toBeVisible();
  await page.reload();
  await expect(conversation(page).getByText("Started here. Finished elsewhere.")).toBeVisible();
});

test("chats are renamed and deleted from the list, the sidebar and their own page", async ({ page }) => {
  const data = await chet();
  const first = data.named("Listed chat");
  const second = data.named("Open chat");
  await data.chat(first, ["Question", "Answer"]);
  const secondId = await data.chat(second, ["Question", "Answer"]);
  await login(page, "chet");
  await page.goto("/chat");

  // Renamed from the list on /chat.
  await choose(recent(page), first, "Rename");
  const renamed = data.named("Renamed chat");
  const rename = page.getByRole("dialog", { name: "Rename chat" });
  await rename.getByLabel("Chat name").fill(renamed);
  await rename.getByRole("button", { name: "Rename", exact: true }).click();
  await expect(rename).toHaveCount(0);
  await expect(recent(page).getByRole("link", { name: renamed })).toBeVisible();
  await expect(sidebarOf(page).getByRole("button", { name: renamed, exact: true })).toBeVisible();

  // Renamed from the sidebar while open: the header follows.
  await sidebarOf(page).getByRole("button", { name: second, exact: true }).click();
  await expect(heading(page, second)).toBeVisible();
  await choose(sidebarOf(page), second, "Rename");
  const again = data.named("Open chat renamed");
  await rename.getByLabel("Chat name").fill(again);
  await rename.getByRole("button", { name: "Rename", exact: true }).click();
  await expect(heading(page, again)).toBeVisible();

  // Deleting another chat stays on this page.
  const remove = async (scope: ReturnType<typeof main>, title: string) => {
    await choose(scope, title, "Delete");
    const dialog = page.getByRole("dialog", { name: `Delete ${title}?` });
    await dialog.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(dialog).toHaveCount(0);
  };
  await remove(sidebarOf(page), renamed);
  await expect(sidebarOf(page).getByRole("button", { name: renamed, exact: true })).toHaveCount(0);
  await expect(page).toHaveURL(`/c/${secondId}`);

  // Deleting the open one leaves it.
  await remove(main(page).locator("header"), again);
  await expect(page).toHaveURL("/chat");
  await expect(main(page).getByText(again)).toHaveCount(0);
  await page.goto(`/c/${secondId}`);
  await expect(page.getByText("Oops! Page not found")).toBeVisible();
});

test("someone else's chat reads as not found", async ({ page }) => {
  const data = await chet();
  const title = data.named("Private chat");
  const id = await data.chat(title, ["A private question"]);
  await login(page, "ava");
  await page.goto(`/c/${id}`);
  await expect(page.getByText("Oops! Page not found")).toBeVisible();
  await expect(page.getByText("A private question")).toHaveCount(0);
  await expect(page.getByText(title)).toHaveCount(0);

  const answer = await page.request.post("/api/chat", { data: { chatId: id } });
  expect(answer.status()).toBe(404);
});

test("an image in an answer isn't loaded", async ({ page }) => {
  const data = await chet();
  await stubChatAi({ reply: "Look: ![a chart](https://evil.example/leak.png?d=secret) [notes](https://example.com/notes)" });
  const fetched: string[] = [];
  page.on("request", (request) => request.url().includes("evil.example") && fetched.push(request.url()));
  await login(page, "chet");
  await page.goto("/chat");

  await ask(page, data.named("Show me a chart"));
  const link = conversation(page).getByRole("link", { name: "notes" });
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  await expect(conversation(page).getByText("(https://example.com/notes)")).toBeVisible();
  await expect(main(page).locator("img")).toHaveCount(0);
  expect(fetched).toEqual([]);
});

test("the view follows new text only from the bottom", async ({ page }) => {
  const data = await chet();
  const long = Array.from({ length: 80 }, (_, i) => `Line ${i}`).join("\n\n");
  const id = await data.chat(data.named("A long chat"), ["Question", long]);
  const ai = await stubChatAi({ reply: `${long}\n\nThe very end.`, hold: true });
  await login(page, "chet");
  await page.goto(`/c/${id}`);

  const scroller = main(page).locator("[data-chat-scroll]");
  const fromBottom = () => scroller.evaluate((box) => box.scrollHeight - box.scrollTop - box.clientHeight);
  await expect.poll(fromBottom).toBeLessThan(2);

  await ask(page, "Again");
  // The first half of the new answer has arrived: the line is there a second time.
  await expect(main(page).getByText("Line 0", { exact: true })).toHaveCount(2);
  await expect.poll(fromBottom).toBeLessThan(2);
  // Scroll events are delivered with the next frame: wait for it, so the page has noticed.
  await scroller.evaluate(
    (box) =>
      new Promise((resolve) => {
        box.scrollTop = 0;
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      }),
  );
  await ai.release();
  await expect(conversation(page).getByText("The very end.")).toBeAttached();
  expect(await scroller.evaluate((box) => box.scrollTop)).toBe(0);
});

test("a folder chosen by keyboard sends its lectures and its subfolders', in follow-ups too", async ({ page }) => {
  const { data, folder, top, nested, outside } = await course();
  const ai = await stubChatAi({ reply: "Both are about cells." });
  await login(page, "chet");
  await page.goto("/chat");

  // An email address opens nothing.
  await composer(page).fill("mail me@example");
  await expect(menu(page)).toHaveCount(0);

  await composer(page).fill(`Compare @${folder}`);
  await expect(option(page, folder).first()).toHaveAttribute("aria-selected", "true");
  await expect(composer(page)).toHaveAttribute("aria-activedescendant", (await option(page, folder).first().getAttribute("id"))!);
  await expect(main(page).getByRole("status").filter({ hasText: /\d results?/ })).toBeAttached();
  // The subfolder matches by its path; Down and Up move between the two.
  await composer(page).press("ArrowDown");
  await expect(option(page, folder).nth(1)).toHaveAttribute("aria-selected", "true");
  await composer(page).press("ArrowUp");

  await composer(page).press("Escape");
  await expect(menu(page)).toHaveCount(0);
  await composer(page).pressSequentially("x");
  await composer(page).press("Backspace");
  await expect(menu(page)).toHaveCount(0);
  // A new "@" opens it again.
  await composer(page).fill("Compare ");
  await composer(page).pressSequentially(`@${folder}`);
  await composer(page).press("Enter");

  await expect(menu(page)).toHaveCount(0);
  await expect(composer(page)).toHaveValue("Compare ");
  await expect(composer(page)).toBeFocused();
  await expect(chips(page)).toHaveText([new RegExp(folder)]);
  await expect(main(page).getByText("Using: 1 selected")).toBeVisible();
  // What is chosen isn't offered again; what is inside it still is.
  await composer(page).pressSequentially(`@${folder}`);
  await expect(option(page, folder).first()).toBeVisible();
  await expect(menu(page).getByRole("option", { name: `${folder} Home`, exact: true })).toHaveCount(0);
  const question = data.named("the lectures");
  await composer(page).fill(`Compare ${question}`);
  await composer(page).press("Enter");

  await expect(conversation(page).getByText("Both are about cells.")).toBeVisible();
  await expect(conversation(page).getByRole("list", { name: "Asked about" })).toContainText(folder);
  await expect(conversation(page).getByText("Used 2 recordings")).toBeVisible();
  const sent = (await ai.requests())[0];
  expect(sent.sources.map((s) => s.title).sort()).toEqual([nested.title, top.title].sort());
  expect(sent.catalog).not.toContain(outside.title);
  expect(JSON.stringify(sent.sources)).not.toContain(outside.text);

  // The chip stays for a follow-up, also after a reload.
  await expect(chips(page)).toHaveText([new RegExp(folder)]);
  await page.reload();
  await expect(chips(page)).toHaveText([new RegExp(folder)]);
  await ask(page, "And then?");
  await expect(conversation(page).getByText("Both are about cells.")).toHaveCount(2);
  expect((await ai.requests()).at(-1)!.sources.map((s) => s.title)).toHaveLength(2);

  // Removed, the next question covers everything again.
  await chips(page).getByRole("button", { name: `Remove ${folder}` }).click();
  await expect(composer(page)).toBeFocused();
  await ask(page, "Everything?");
  await expect(conversation(page).getByText("Both are about cells.")).toHaveCount(3);
  expect((await ai.requests()).at(-1)!.sources.map((s) => s.title)).toContain(outside.title);
});

test("a question carries the Planner items its mentions cover", async ({ page }) => {
  const { data, folder, top, nested } = await course();
  const admin = adminClient();
  const { user_id, folder_id } = (await admin.from("recordings").select("user_id, folder_id").eq("id", top.id).single().throwOnError()).data!;
  // The browser's clock is frozen at Thursday 15 January 2026, and the app sends its date.
  const add = (title: string, values: { folder_id?: string; recording_id?: string; status?: string; due_date?: string } = {}) =>
    admin.from("planner_items").insert({ user_id, type: "assignment", title, due_date: "2026-01-18", ...values }).throwOnError();

  const [added, found, dismissed, past, outside, trashed] = ["Added", "Found", "Dismissed", "Long past", "Outside", "Trashed"].map(data.named);
  await add(added, { folder_id: folder_id! });
  await add(found, { recording_id: nested.id, status: "suggested" });
  await add(dismissed, { folder_id: folder_id!, status: "dismissed" });
  await add(past, { folder_id: folder_id!, due_date: "2025-11-01" });
  await add(outside);
  const gone = await data.recording(data.named("Gone lecture"), folder_id);
  await add(trashed, { recording_id: gone, status: "suggested" });
  await data.trashed("recordings", gone);

  const ai = await stubChatAi({ reply: "Two things are due." });
  await login(page, "chet");
  await page.goto("/chat");
  await composer(page).fill(`@${folder}`);
  await composer(page).press("Enter");
  await expect(chips(page)).toHaveText([new RegExp(folder)]);
  await ask(page, data.named("What is due?"));
  await expect(conversation(page).getByText("Two things are due.")).toBeVisible();

  const [{ planner }] = await ai.requests();
  expect(planner).toContain("Today is Thursday, 2026-01-15.");
  expect(planner).toContain(added);
  expect(planner).toMatch(new RegExp(`${found} \\| Home / ${folder} / .+ \\| suggested`));
  for (const title of [dismissed, past, outside, trashed]) expect(planner).not.toContain(title);
});

test("an answer offers Planner items, which are saved only when Add is pressed", async ({ page }) => {
  const { data, folder, top } = await course();
  const admin = adminClient();
  const { user_id, folder_id } = (await admin.from("recordings").select("user_id, folder_id").eq("id", top.id).single().throwOnError()).data!;
  const [listed, fresh] = ["Listed exam", "New quiz"].map(data.named);
  const existing = await admin
    .from("planner_items")
    .insert({ user_id, folder_id, type: "exam", title: listed, due_date: "2026-01-23" })
    .select("id")
    .single()
    .throwOnError();
  const saved = async () => (await admin.from("planner_items").select("folder_id, due_date, due_time, status").eq("title", fresh).throwOnError()).data!;

  const offer = (values: object) => `<<<ADD TO PLANNER>>>\n${JSON.stringify(values)}\n<<<END ADD TO PLANNER>>>`;
  const course_ = `Home / ${folder}`;
  const reply = [
    "Two things are coming up.",
    offer({ type: "exam", title: listed, date: "2026-01-23", time: null, source: null, course: course_ }),
    offer({ type: "quiz", title: fresh, date: "2026-01-20", time: "09:00", source: null, course: course_ }),
  ].join("\n");
  const ai = await stubChatAi({ reply, hold: true });
  await login(page, "chet");
  await page.goto("/chat");
  await ask(page, data.named("What is coming up?"));

  // Half the answer has arrived, which ends inside the first block.
  await expect(main(page).getByText("Two things are coming up.")).toBeVisible();
  await expect(main(page).getByText("<<<")).toHaveCount(0);
  await ai.release();

  const cards = conversation(page).getByRole("list", { name: "Suggested for your Planner" }).getByRole("listitem");
  await expect(cards).toHaveCount(2);
  await expect(conversation(page).getByText("<<<")).toHaveCount(0);
  await expect(cards.first().getByRole("link", { name: "Already in Planner" })).toHaveAttribute("href", `/planner?item=${existing.data!.id}`);
  await expect(cards.last()).toContainText(`Quiz · ${folder} · Tue, Jan 20, 2026 at 9:00 AM`);
  const add = cards.last().getByRole("button", { name: `Add ${fresh} to your Planner` });
  await expect(add).toBeEnabled();
  expect(await saved()).toHaveLength(0);

  // At a phone's width, with the keyboard.
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await add.focus();
  await page.keyboard.press("Enter");
  const open = cards.last().getByRole("link", { name: "Open in Planner" });
  await expect(open).toBeFocused();
  expect(await saved()).toEqual([{ folder_id, due_date: "2026-01-20", due_time: "09:00:00", status: "confirmed" }]);

  // The answer is stored as written, so after a reload the cards are read from it again.
  await page.reload();
  await expect(cards.getByRole("link", { name: "Already in Planner" })).toHaveCount(2);
  await expect(conversation(page).getByRole("button", { name: /to your Planner/ })).toHaveCount(0);
  expect(await saved()).toHaveLength(1);

  await cards.last().getByRole("link", { name: "Already in Planner" }).click();
  await expect(page.getByRole("dialog")).toContainText(folder);
});

test("the @ button, the mouse and Tab choose mentions", async ({ page }) => {
  const { top, outside } = await course();
  await login(page, "chet");
  await page.goto("/chat");

  await composer(page).fill("About");
  await atButton(page).click();
  await expect(composer(page)).toHaveValue("About @");
  await expect(menu(page).getByRole("group", { name: "Folders" })).toBeVisible();
  await expect(menu(page).getByRole("group", { name: "Recordings" })).toBeVisible();
  await composer(page).pressSequentially(top.title);
  await option(page, top.title).click();
  await expect(composer(page)).toHaveValue("About ");
  await expect(composer(page)).toBeFocused();

  await composer(page).pressSequentially(`@${outside.title}`);
  await composer(page).press("Tab");
  await expect(composer(page)).toBeFocused();
  await expect(chips(page)).toHaveText([new RegExp(top.title), new RegExp(outside.title)]);
  await expect(main(page).getByText("Using: 2 selected")).toBeVisible();

  // Words that name nothing are only words.
  await composer(page).pressSequentially("@nothing is called this");
  await expect(menu(page)).toHaveCount(0);
});

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true });

  test("a tap chooses a mention and keeps the text box focused", async ({ page }) => {
    const { top } = await course();
    await login(page, "chet");
    await page.goto("/chat");

    await atButton(page).tap();
    await composer(page).pressSequentially(top.title);
    await option(page, top.title).tap();
    await expect(chips(page)).toHaveText([new RegExp(top.title)]);
    await expect(composer(page)).toBeFocused();
  });
});

test("something mentioned and then deleted is never widened to everything", async ({ page }) => {
  const { data, top } = await course();
  const ai = await stubChatAi({ reply: "Fine." });
  await login(page, "chet");
  await page.goto("/chat");

  await composer(page).fill(`@${top.title}`);
  await composer(page).press("Enter");
  await data.trashed("recordings", top.id);
  const question = data.named("What was said?");
  await composer(page).pressSequentially(question);
  await composer(page).press("Enter");

  await expect(main(page).getByRole("alert")).toContainText("no longer available");
  await expect(composer(page)).toHaveValue(question);
  await expect(chips(page)).toContainText("(no longer available)");
  expect(await ai.requests()).toHaveLength(0);

  await chips(page).getByRole("button", { name: `Remove ${top.title}` }).click();
  await composer(page).press("Enter");
  await expect(conversation(page).getByText("Fine.")).toBeVisible();
});

test("cited numbers link to their recordings while those exist", async ({ page }) => {
  const { data, top } = await course();
  await stubChatAi({ reply: "Enzymes help [1], unlike this [7]." });
  await login(page, "chet");
  await page.goto("/chat");

  await composer(page).fill(`@${top.title}`);
  await composer(page).press("Enter");
  await ask(page, data.named("What helps?"));

  const source = conversation(page).getByRole("link", { name: `Source 1: ${top.title}` });
  await expect(source).toHaveText("[1]");
  await expect(conversation(page).getByRole("link")).toHaveCount(1);
  await expect(conversation(page).getByText("Used 1 recording")).toBeVisible();
  await expect(page).toHaveURL(/\/c\//);
  const chatUrl = page.url();
  await source.click();
  await expect(page).toHaveURL(`/r/${top.id}`);

  await data.trashed("recordings", top.id);
  await page.goto(chatUrl);
  await expect(conversation(page).getByText("Enzymes help [1], unlike this [7].")).toBeVisible();
  await expect(conversation(page).getByRole("link")).toHaveCount(0);
});

test("logged-out visitors are sent to the landing page", async ({ page }) => {
  for (const path of ["/chat", `/c/${ids.chet.recording}`]) {
    await page.goto(path);
    await expect(page).toHaveURL("/");
  }
});

test.describe("when the lectures don't fit one question", () => {
  /**
   * Three lectures of 2,000 characters, of which one fits the test server's budget
   * (playwright.config.ts). Their index is written here, marked indexed so the
   * background job leaves it alone, since the stub's vectors
   * depend only on the length of a text: the oldest lecture is the one nearest a
   * question of `length` characters, and the others are far from it.
   */
  async function library(length: number) {
    const data = await arrange(ids.rory.anchor);
    const admin = adminClient();
    const owner = (await admin.from("folders").select("user_id").eq("id", ids.rory.anchor).single().throwOnError()).data!.user_id;
    const created: string[] = [];
    const lecture = async (name: string, topic: string, nearest: boolean) => {
      const title = data.named(name);
      const id = await data.recording(title, null);
      created.push(id);
      await data.transcript(id, `${topic}. `.repeat(200).slice(0, 2_000));
      const vector = stubVector(nearest ? length : length + 2);
      await admin.from("recording_ai").upsert({ recording_id: id, indexed_at: new Date().toISOString() }).throwOnError();
      await admin.from("recording_passages").insert({ recording_id: id, user_id: owner, seq: 0, start: 0, embedding: vector }).throwOnError();
      return { id, title };
    };
    // Created oldest first, so the newest is the one chosen without a ranking.
    const old = await lecture("Enzymes lecture", "Enzymes speed up reactions", true);
    const middle = await lecture("Osmosis lecture", "Osmosis moves water across membranes", false);
    const newest = await lecture("Trade lecture", "Medieval trade routes crossed deserts", false);
    return {
      data,
      owner,
      old,
      middle,
      newest,
      // The next test starts from the lectures it makes.
      cleanup: () => admin.from("recordings").delete().in("id", created).throwOnError(),
    };
  }

  const QUESTION = "What did the lecture on enzymes say?";
  const titlesSent = async (ai: Awaited<ReturnType<typeof stubChatAi>>) => (await ai.requests()).at(-1)!.sources.map((s) => s.title);

  test("a question sends the lecture it is about, whole, however old it is", async ({ page }) => {
    const lectures = await library(QUESTION.length);
    const ai = await stubChatAi({ reply: "Enzymes speed up reactions [1]." });
    try {
      await login(page, "rory");
      await page.goto("/chat");
      await ask(page, QUESTION);

      await expect(conversation(page).getByText("Enzymes speed up reactions", { exact: false }).first()).toBeVisible();
      expect(await titlesSent(ai)).toEqual([lectures.old.title]);
      expect((await ai.requests()).at(-1)!.sources[0].text).toContain("Enzymes speed up reactions");
      await expect(conversation(page).getByText("Used 1 recording · chosen for your question · 2 left out")).toBeVisible();
      await expect(conversation(page).getByText("Type @ to choose fewer")).toBeVisible();
    } finally {
      await lectures.cleanup();
    }
  });

  test("a follow-up keeps the lectures of the answer before it", async ({ page }) => {
    const lectures = await library(QUESTION.length);
    const ai = await stubChatAi({ reply: "Enzymes speed up reactions [1]." });
    try {
      await login(page, "rory");
      await page.goto("/chat");
      await ask(page, QUESTION);
      await expect(conversation(page).getByText("Used 1 recording", { exact: false })).toHaveCount(1);

      // On its own this question is nearest the other two lectures.
      const before = (await indexRequests(lectures.owner)).length;
      await ask(page, `${QUESTION}??`);
      await expect(conversation(page).getByText("Used 1 recording", { exact: false })).toHaveCount(2);
      expect(await titlesSent(ai)).toEqual([lectures.old.title]);

      // It was read together with the question before it.
      const embeds = (await indexRequests(lectures.owner)).slice(before).filter((r) => r.embed?.texts.includes(`${QUESTION}??`));
      expect(embeds[0].embed!.texts).toEqual([`${QUESTION}??`, QUESTION]);
    } finally {
      await lectures.cleanup();
    }
  });

  test("a question whose embedding fails still gets an answer, from the newest lecture", async ({ page }) => {
    const lectures = await library(QUESTION.length);
    const ai = await stubChatAi({ reply: "Trade [1]." });
    await stubIndexAi(500);
    try {
      await login(page, "rory");
      await page.goto("/chat");
      await ask(page, QUESTION);

      await expect(conversation(page).getByText("Trade [1].", { exact: false }).first()).toBeVisible();
      expect(await titlesSent(ai)).toEqual([lectures.newest.title]);
      await expect(conversation(page).getByText("Used 1 recording · 2 left out")).toBeVisible();
      await expect(conversation(page).getByText("chosen for your question")).toHaveCount(0);
    } finally {
      await stubIndexAi(200);
      await lectures.cleanup();
    }
  });

  test("what a question mentions is exactly what it sends, with nothing ranked", async ({ page }) => {
    const lectures = await library(QUESTION.length);
    const ai = await stubChatAi({ reply: "Osmosis [1]." });
    try {
      await login(page, "rory");
      await page.goto("/chat");
      const before = (await indexRequests(lectures.owner)).length;

      await composer(page).fill("About ");
      await atButton(page).click();
      await composer(page).pressSequentially(lectures.middle.title);
      await option(page, lectures.middle.title).click();
      await composer(page).pressSequentially(QUESTION);
      await composer(page).press("Enter");

      await expect(conversation(page).getByText("Osmosis [1].", { exact: false }).first()).toBeVisible();
      expect(await titlesSent(ai)).toEqual([lectures.middle.title]);
      await expect(conversation(page).getByText("chosen for your question")).toHaveCount(0);
      expect((await indexRequests(lectures.owner)).slice(before).filter((r) => r.embed)).toEqual([]);
    } finally {
      await lectures.cleanup();
    }
  });
});
