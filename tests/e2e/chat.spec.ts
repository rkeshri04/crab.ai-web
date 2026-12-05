import { expect, test, type Page } from "@playwright/test";
import { login, stubChatAi } from "./support/app";
import { arrange, choose, heading, main, sidebarOf } from "./support/arrange";
import { ids, transcripts } from "./support/data";

// The AI stub is one shared server process, so these run one at a time.
test.describe.configure({ mode: "serial" });

const chet = () => arrange(ids.chet.recording, "recordings");

const composer = (page: Page) => main(page).getByRole("textbox", { name: "Message" });
const conversation = (page: Page) => main(page).getByRole("log", { name: "Conversation" });
const recent = (page: Page) => main(page).getByRole("region", { name: "Recent chats" });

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

test("logged-out visitors are sent to the landing page", async ({ page }) => {
  for (const path of ["/chat", `/c/${ids.chet.recording}`]) {
    await page.goto(path);
    await expect(page).toHaveURL("/");
  }
});
