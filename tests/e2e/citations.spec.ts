import { expect, test, type Page } from "@playwright/test";
import { login, stubChatAi } from "./support/app";
import { arrange, main } from "./support/arrange";
import { ids } from "./support/data";
import { adminClient } from "./support/recording";

/** Cited lectures: their names in an answer, and the box that shows their transcript over the chat. */

const conversation = (page: Page) => main(page).getByRole("log", { name: "Conversation" });
const citation = (page: Page, title: string) => conversation(page).getByRole("button", { name: title, exact: true });
const composer = (page: Page) => main(page).getByRole("textbox", { name: "Message" });
/** The box once it is open to stay. */
const dialog = (page: Page, title: string) => page.getByRole("dialog", { name: title });
/** The box in any state. */
const box = (page: Page) => page.locator("[popover]");

/** A saved chat of chet's whose answer cites two lectures and one that doesn't exist. */
async function citedChat({ name = "Cells", before = "" } = {}) {
  const data = await arrange(ids.chet.recording, "recordings");
  const admin = adminClient();
  const lecture = async (title: string, paragraphs: string[]) => {
    const id = await data.recording(title, null);
    const chunks = paragraphs.map((transcript, i) => ({ recording_id: id, chunk_index: i, transcript, start_time: i * 40, end_time: i * 40 + 30 }));
    await admin.from("chunks").insert(chunks).throwOnError();
    return { id, title };
  };
  const cells = await lecture(data.named(name), ["Cells divide.", ...Array.from({ length: 30 }, (_, i) => `Paragraph ${i} about cells.`)]);
  const trade = await lecture(data.named("Trade"), ["Routes crossed deserts."]);
  const chat = await data.chat(data.named("Cited"), ["What happened?", `${before}Cells split [1], goods moved [2], unlike this [7].`]);
  const context = { used: 2, shortened: 0, leftOut: 0, sources: { "1": cells.id, "2": trade.id } };
  await admin.from("chat_messages").update({ context }).eq("chat_id", chat).eq("role", "assistant").throwOnError();
  return { data, cells, trade, path: `/c/${chat}` };
}

/**
 * A saved chat of chet's about one lecture of ten minutes, whose question mentions it.
 * Its answer cites the lecture as `[1]`. Each paragraph says when it starts.
 */
async function timedChat(answer: string) {
  const data = await arrange(ids.chet.recording, "recordings");
  const admin = adminClient();
  const title = data.named("Osmosis and how water moves");
  const id = await data.recording(title, null, { duration: 600 });
  const spoken = Array.from({ length: 15 }, (_, i): [number, string] => [i * 40, `Said at second ${i * 40}. ${"Water moves on. ".repeat(12)}`]);
  await data.paragraphs(id, spoken);
  const chat = await data.chat(data.named("Timed"), ["How does water move?", answer]);
  const context = { used: 1, shortened: 0, leftOut: 0, sources: { "1": id } };
  await admin.from("chat_messages").update({ context }).eq("chat_id", chat).eq("role", "assistant").throwOnError();
  const mentions = [{ type: "recording", id, name: title }];
  await admin.from("chat_messages").update({ mentions }).eq("chat_id", chat).eq("role", "user").throwOnError();
  return { id, title, path: `/c/${chat}` };
}

/** The paragraph the box opened at. */
const citedParagraph = (page: Page) => box(page).locator("[aria-current=true]");
/** How far a paragraph is below the top of the box's text. */
const belowTop = (page: Page) =>
  citedParagraph(page).evaluate((el) => Math.round(el.getBoundingClientRect().top - el.closest("[role=region]")!.getBoundingClientRect().top));

/** Makes the page's Server Actions fail, as without a connection, until the returned function is called. */
async function breakActions(page: Page) {
  const pattern = /\/c\//;
  await page.route(pattern, (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
  return () => page.unroute(pattern);
}

test("a citation is the lecture's name, and opens its transcript without leaving the chat", async ({ page }) => {
  const { data, cells, trade, path } = await citedChat();
  await login(page, "chet");
  await page.goto(path);

  await expect(conversation(page).getByText(`Cells split ${cells.title}, goods moved ${trade.title}, unlike this [7].`)).toBeVisible();
  await citation(page, cells.title).click();
  await expect(dialog(page, cells.title)).toBeFocused();
  await expect(citation(page, cells.title)).toHaveAttribute("aria-expanded", "true");
  await expect(dialog(page, cells.title).getByText("Cells divide.")).toBeVisible();
  await expect(dialog(page, cells.title).locator("time").nth(1)).toHaveText("0:40");
  await expect(page).toHaveURL(path);

  // The pointer leaving doesn't close it, nor does another citation it passes.
  await citation(page, trade.title).hover();
  await page.waitForTimeout(700);
  await expect(dialog(page, cells.title)).toBeVisible();

  // Another citation takes the box over.
  await citation(page, trade.title).click();
  await expect(dialog(page, trade.title)).toBeFocused();
  await expect(box(page)).toHaveCount(1);
  await dialog(page, trade.title).getByRole("link", { name: "Open lecture" }).click();
  await expect(page).toHaveURL(`/r/${trade.id}`);

  // A lecture in Trash goes back to its number.
  await data.trashed("recordings", trade.id);
  await page.goto(path);
  await expect(conversation(page).getByText("goods moved [2], unlike this [7].")).toBeVisible();
  await expect(citation(page, cells.title)).toBeVisible();
  await expect(conversation(page).getByRole("button")).toHaveCount(1);
});

test("Escape, Close, a click outside and the citation itself close the box", async ({ page }) => {
  const { cells, path } = await citedChat();
  await login(page, "chet");
  await page.goto(path);
  const source = citation(page, cells.title);

  await source.click();
  await expect(dialog(page, cells.title)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(box(page)).toHaveCount(0);
  await expect(source).toBeFocused();

  await source.click();
  await dialog(page, cells.title).getByRole("button", { name: "Close" }).click();
  await expect(box(page)).toHaveCount(0);
  await expect(source).toBeFocused();

  await source.click();
  await expect(dialog(page, cells.title)).toBeFocused();
  await source.click();
  await expect(box(page)).toHaveCount(0);

  // The chat stays usable: what is clicked gets the focus.
  await source.click();
  await expect(dialog(page, cells.title)).toBeFocused();
  await composer(page).click();
  await expect(box(page)).toHaveCount(0);
  await expect(composer(page)).toBeFocused();
});

test("resting the pointer on a citation previews it", async ({ page }) => {
  const { cells, trade, path } = await citedChat();
  await login(page, "chet");
  await page.goto(path);
  // The page sends other Server Actions too: a read names its lecture.
  const reads: string[] = [];
  page.on("request", (request) => {
    const body = (request.method() === "POST" && request.postData()) || "";
    reads.push(...[cells.id, trade.id].filter((id) => body.includes(id)));
  });
  await composer(page).click();

  // Passing over one opens nothing and reads nothing.
  await citation(page, cells.title).hover();
  await composer(page).hover();
  await page.waitForTimeout(600);
  await expect(box(page)).toHaveCount(0);
  expect(reads).toEqual([]);

  await citation(page, cells.title).hover();
  await expect(box(page).getByText("Cells divide.")).toBeVisible();
  await expect(composer(page)).toBeFocused();
  await expect(citation(page, cells.title)).toHaveAttribute("aria-expanded", "false");

  // It stays while the pointer is in it.
  await box(page).getByText("Cells divide.").hover();
  await page.waitForTimeout(600);
  await expect(box(page)).toBeVisible();
  await composer(page).hover();
  await expect(box(page)).toHaveCount(0);
  await expect(composer(page)).toBeFocused();

  // One box at a time, and a transcript is read once.
  await citation(page, trade.title).hover();
  await expect(box(page).getByText("Routes crossed deserts.")).toBeVisible();
  await citation(page, cells.title).hover();
  await expect(box(page).getByText("Cells divide.")).toBeVisible();
  await expect(box(page)).toHaveCount(1);
  expect(reads).toEqual([cells.id, trade.id]);

  // A click keeps it.
  await citation(page, cells.title).click();
  await expect(dialog(page, cells.title)).toBeFocused();
  await composer(page).hover();
  await page.waitForTimeout(600);
  await expect(dialog(page, cells.title)).toBeVisible();
});

test("a transcript that can't be read offers Retry, and the lecture", async ({ page }) => {
  const { cells, path } = await citedChat();
  await login(page, "chet");
  await page.goto(path);
  const mend = await breakActions(page);

  await citation(page, cells.title).click();
  const opened = dialog(page, cells.title);
  await expect(opened.getByRole("alert")).toHaveText("Couldn't load the transcript.");
  await expect(opened.getByRole("link", { name: "Open lecture" })).toHaveAttribute("href", `/r/${cells.id}`);

  await mend();
  await opened.getByRole("button", { name: "Retry" }).click();
  await expect(opened.getByText("Cells divide.")).toBeVisible();
  await expect(opened).toBeFocused();
});

test("the keyboard alone opens, reads and leaves the box", async ({ page }) => {
  const { cells, path } = await citedChat();
  await login(page, "chet");
  await page.goto(path);

  await citation(page, cells.title).focus();
  await page.keyboard.press("Enter");
  const opened = dialog(page, cells.title);
  await expect(opened).toBeFocused();
  await expect(opened.getByText("Cells divide.")).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(opened.getByRole("link", { name: "Open lecture" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(opened.getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Tab");
  const text = opened.getByRole("region", { name: "Transcript" });
  await expect(text).toBeFocused();
  await page.keyboard.press("End");
  await expect.poll(() => text.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  await expect(citation(page, cells.title)).toBeFocused();
});

test("scrolling the box leaves the chat where it is, and scrolling the chat takes the box along", async ({ page }) => {
  const { cells, path } = await citedChat({ before: "Some earlier line.\n\n".repeat(60) });
  await login(page, "chet");
  await page.goto(path);
  const scroller = main(page).locator("[data-chat-scroll]");
  const chatTop = () => scroller.evaluate((el) => el.scrollTop);

  await citation(page, cells.title).click();
  const text = dialog(page, cells.title).getByRole("region", { name: "Transcript" });
  await expect(text.getByText("Cells divide.")).toBeVisible();
  const before = await chatTop();
  await text.hover();
  // Further than the transcript goes.
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, 5_000);
  await expect.poll(() => text.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight)).toBeLessThan(2);
  await page.mouse.wheel(0, 500);
  await page.waitForTimeout(200);
  expect(await chatTop()).toBe(before);

  const gap = async () => {
    const [cited, shown] = [await citation(page, cells.title).boundingBox(), await box(page).boundingBox()];
    return Math.round(cited!.y - (shown!.y + shown!.height));
  };
  expect(await gap()).toBe(6);
  await scroller.evaluate((el) => void (el.scrollTop -= 60));
  await expect.poll(chatTop).toBe(before - 60);
  await expect.poll(gap).toBe(6);
});

test("an answer still being written doesn't close the box", async ({ page }) => {
  const { path } = await citedChat();
  // Held halfway: the citation is in the first half.
  const ai = await stubChatAi({ reply: `Enzymes [1] help. ${"And so it goes on. ".repeat(20)}The very end.`, hold: true });
  await login(page, "chet");
  await page.goto(path);
  await composer(page).fill("Go on");
  await composer(page).press("Enter");
  await expect(main(page).getByText("Enzymes", { exact: false })).toBeVisible();

  // Which lecture is number 1 is up to the server, so the one opened is found by its place.
  const cited = main(page).locator("#citation-3-0");
  const title = await cited.innerText();
  await cited.click();
  await expect(dialog(page, title)).toBeFocused();
  await ai.release();
  await expect(conversation(page).getByText("The very end.")).toBeAttached();
  await expect(dialog(page, title)).toBeVisible();

  // The whole answer is a new element, which still gets the focus back.
  await page.keyboard.press("Escape");
  await expect(cited).toBeFocused();
});

test("a cited time opens the box at its moment, and the lecture there too", async ({ page }) => {
  // 5:30 is within the paragraph that starts at 5:20.
  const { id, title, path } = await timedChat("It moves [1 @ 5:30][1 @ 8:00], as a whole [1], never so [1 @ 10:01] or [7 @ 0:40].");
  await login(page, "chet");
  await page.goto(path);
  await expect(conversation(page).getByText(`It moves ${title} · 5:30 8:00, as a whole ${title}, never so ${title} or [7].`)).toBeVisible();

  // Copied, it reads as it does here.
  const copied = await conversation(page).locator("p", { hasText: "It moves" }).evaluate((el) => {
    getSelection()!.selectAllChildren(el);
    const text = getSelection()!.toString();
    getSelection()!.removeAllRanges();
    return text;
  });
  expect(copied).not.toContain("\n");

  // A preview opens there as well, without moving the chat.
  const chatTop = () => main(page).locator("[data-chat-scroll]").evaluate((el) => el.scrollTop);
  const before = await chatTop();
  await citation(page, `${title} · 5:30`).hover();
  await expect(citedParagraph(page)).toContainText("Said at second 320.");
  await expect(citedParagraph(page)).toBeInViewport();
  expect(await belowTop(page)).toBe(12);
  expect(await chatTop()).toBe(before);

  // The other time of the same lecture, from the keyboard and already read.
  await citation(page, `${title} · 8:00`).focus();
  await page.keyboard.press("Enter");
  await expect(dialog(page, title)).toBeFocused();
  await expect(citedParagraph(page)).toContainText("Said at second 480.");
  await expect(citedParagraph(page)).toBeInViewport();

  await dialog(page, title).getByRole("link", { name: "Open lecture" }).click();
  await expect(page).toHaveURL(`/r/${id}?t=480`);
  const paragraph = main(page).getByRole("group", { name: "8:00", exact: true });
  await expect(paragraph).toBeFocused();
  await expect(paragraph).toBeInViewport();
});

test("a lecture cited without a time opens at its start", async ({ page }) => {
  const { id, title, path } = await timedChat("It moves [1].");
  await login(page, "chet");
  await page.goto(path);
  await citation(page, title).click();
  await expect(dialog(page, title).getByText("Said at second 0.")).toBeInViewport();
  await expect(citedParagraph(page)).toHaveCount(0);
  await expect(dialog(page, title).getByRole("link", { name: "Open lecture" })).toHaveAttribute("href", `/r/${id}`);
});

test("a question sends the lecture's times and marks, and the box the answer opens shows both", async ({ page }) => {
  const { id, title, path } = await timedChat("It moves.");
  await adminClient().from("recording_marks").insert({ recording_id: id, at_seconds: 170 }).throwOnError();
  const ai = await stubChatAi({ reply: "Water moves [1 @ 2:40]." });
  await login(page, "chet");
  await page.goto(path);
  await composer(page).fill("When?");
  await composer(page).press("Enter");

  await citation(page, `${title} · 2:40`).click();
  await expect(citedParagraph(page)).toContainText("Said at second 160.");
  await expect(citedParagraph(page)).toHaveAccessibleName("2:40 Marked at 2:50");
  await expect(box(page).getByText("Marked at")).toHaveCount(1);
  await expect(box(page).getByRole("button", { name: /mark/i })).toHaveCount(0);

  const requests = (await ai.requests()).filter((request) => request.sources.some((source) => source.title === title));
  expect(requests).toHaveLength(1);
  expect(requests[0].marks).toContain("- Source 1: 1 mark, in the paragraphs at [1 @ 2:40]");
  const sent = requests[0].sources.filter((source) => source.title === title);
  expect(sent[0].text).toContain("[2:40] Said at second 160.");
});

test("opening a menu from the keyboard closes the box, which would cover it", async ({ page }) => {
  const { cells, path } = await citedChat();
  await login(page, "chet");
  await page.goto(path);
  await citation(page, cells.title).click();
  await expect(dialog(page, cells.title)).toBeFocused();
  await main(page).getByRole("button", { name: /^Actions for/ }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(box(page)).toHaveCount(0);
});

test.describe("on a phone", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("a tap opens the box inside the window, and long names don't widen the page", async ({ page }) => {
    const { cells, path } = await citedChat({ name: `An introduction to ${"very ".repeat(20)}small cells` });
    await login(page, "chet");
    await page.goto(path);

    await citation(page, cells.title).tap();
    await expect(dialog(page, cells.title)).toBeFocused();
    await expect(dialog(page, cells.title).getByText("Cells divide.")).toBeVisible();
    const shown = (await box(page).boundingBox())!;
    expect(shown.x).toBeGreaterThanOrEqual(8);
    expect(shown.x + shown.width).toBeLessThanOrEqual(382);
    expect(shown.y).toBeGreaterThanOrEqual(8);
    expect(shown.y + shown.height).toBeLessThanOrEqual(836);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    const messages = main(page).locator("[data-chat-scroll]");
    expect(await messages.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);

    await main(page).getByRole("heading", { level: 1 }).tap();
    await expect(box(page)).toHaveCount(0);
  });

  test("a long name is cut short before its time", async ({ page }) => {
    const { title, path } = await timedChat("It moves [1 @ 5:30].");
    await login(page, "chet");
    await page.goto(path);
    const cited = citation(page, `${title} · 5:30`);
    const [button, time] = [(await cited.boundingBox())!, (await cited.getByText("5:30", { exact: true }).boundingBox())!];
    expect(await cited.locator("span").first().evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    expect(time.x + time.width).toBeLessThanOrEqual(button.x + button.width);

    await cited.tap();
    await expect(citedParagraph(page)).toContainText("Said at second 320.");
    await expect(citedParagraph(page)).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
