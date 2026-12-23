import { expect, test, type Page } from "@playwright/test";
import { failAi, login, stubAi } from "./support/app";
import { arrange, main } from "./support/arrange";
import { ids, transcripts } from "./support/data";
import { openAssistant } from "./support/layout";
import { adminClient } from "./support/recording";

// The AI stub is one shared server process, so these run one at a time.
test.describe.configure({ mode: "serial" });

/**
 * Opens ava's recording and waits for the real page. The loading state in
 * between (r/[id]/loading.tsx) shows the same layout with inert AI buttons;
 * only the real page has the full transcript. The assistant's panel is opened if
 * it isn't already, as it is once it has been.
 */
async function openRecording(page: Page) {
  await page.getByRole("main").getByText("Cell Energy").click();
  // The transcript panel itself (the dashboard card shows the same text as a preview).
  await expect(page.locator(".whitespace-pre-line")).toContainText(transcripts.ava[0]);
  if (await page.getByRole("textbox", { name: "Ask about this transcript" }).isHidden()) await openAssistant(page);
}

test("AI assistant: quick actions, free text, markdown replies, history persists", async ({ page }) => {
  const requests = await stubAi("### Summary\nCells make energy.\n\n- **ATP** comes from respiration");
  await login(page, "ava");

  await openRecording(page);
  await expect(page.getByText("No conversation yet. Ask a question!")).toBeVisible();

  // Quick action
  await page.getByRole("button", { name: "Summarize" }).click();
  await expect(page.getByText("Summarize this transcript")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Summary" })).toBeVisible(); // markdown rendered
  await expect(page.getByText("AI is thinking...")).toHaveCount(0);

  // What reached the AI backend
  const first = (await requests())[0];
  expect(first.message).toBe("Summarize this transcript");
  expect(first.transcript).toContain(transcripts.ava[0]);
  expect(first.userId).toMatch(/^[0-9a-f-]{36}$/); // forwarded for rate limiting

  // Free-text question with Enter
  await page.getByPlaceholder("Ask about this...").fill("What produces ATP?");
  await page.getByPlaceholder("Ask about this...").press("Enter");
  await expect(page.getByText("What produces ATP?")).toBeVisible();
  await expect.poll(async () => (await requests()).length).toBe(2);
  expect((await requests())[1].history).toHaveLength(2); // user, assistant (the new question is `message`)

  // History is saved: leave and come back
  await page.getByRole("complementary").getByRole("link", { name: "Home", exact: true }).click();
  // Until the dashboard is there, the recording's own heading would be what gets clicked.
  await expect(page).toHaveURL("/");
  await openRecording(page);
  await expect(page.getByText("Summarize this transcript")).toBeVisible();
  await expect(page.getByText("What produces ATP?")).toBeVisible();

  // ...and across a full reload
  await page.reload();
  // (Scoped to <main>: right after a reload React briefly keeps a hidden streamed copy.)
  await expect(page.getByRole("main").getByText("What produces ATP?")).toBeVisible();
  await expect(page.getByRole("main").getByRole("heading", { name: "Summary" })).toHaveCount(2); // both stubbed replies
});

test("AI assistant: an answer's time goes to that moment beside it, and only questions send times", async ({ page }) => {
  const data = await arrange(ids.nina.folder);
  const id = await data.recording(data.named("Timed lecture"), ids.nina.folder, { duration: 300 });
  const filler = "The membrane lets some things through. ".repeat(40).trim();
  await data.paragraphs(id, [[0, filler], [60, filler], [120, "Osmosis moves water."], [180, filler]]);
  const requests = await stubAi("Water moves by osmosis [2:00].");
  await login(page, "nina");
  await page.goto(`/r/${id}`);
  await openAssistant(page);

  await main(page).getByRole("textbox", { name: "Ask about this transcript" }).fill("How does water move?");
  await page.keyboard.press("Enter");
  const time = main(page).getByRole("button", { name: "Go to 2:00", exact: true });
  await expect(page.getByText("AI is thinking...")).toHaveCount(0);
  const paragraph = main(page).getByRole("group", { name: "2:00", exact: true });
  await expect(paragraph).not.toBeInViewport();
  await time.click();
  await expect(paragraph).toBeFocused();
  await expect(paragraph).toBeInViewport();
  await expect(paragraph).toHaveCSS("outline-style", "solid");
  await expect(time).toBeVisible(); // the panel stays open

  await main(page).getByRole("button", { name: "Summarize" }).click();
  await expect.poll(async () => (await requests()).length).toBe(2);
  const [question, summary] = await requests();
  expect(question.transcript).toContain("[2:00] Osmosis moves water. [3:00]");
  expect(summary.transcript).toContain("Osmosis moves water.");
  expect(summary.transcript).not.toMatch(/\[\d+:\d+\]/);
});

test("AI assistant: a question sends the marks, but not a removed one", async ({ page }) => {
  const data = await arrange(ids.nina.folder);
  const id = await data.recording(data.named("Marked lecture"), ids.nina.folder, { duration: 300 });
  await data.paragraphs(id, [[0, "Welcome."], [60, "Osmosis moves water."], [120, "Cells divide."]]);
  await adminClient().from("recording_marks").insert([70, 130].map((at_seconds) => ({ recording_id: id, at_seconds }))).throwOnError();
  const requests = await stubAi("You marked osmosis [1:00].");
  await login(page, "nina");
  await page.goto(`/r/${id}`);
  await openAssistant(page);
  const ask = async (question: string, count: number) => {
    await main(page).getByRole("textbox", { name: "Ask about this transcript" }).fill(question);
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await requests()).length).toBe(count);
    await expect(page.getByText("AI is thinking...")).toHaveCount(0);
  };

  await ask("What did I mark?", 1);
  await main(page).getByRole("button", { name: "Remove mark at 2:10" }).click();
  await expect
    .poll(async () => (await adminClient().from("recording_marks").select("at_seconds").eq("recording_id", id).throwOnError()).data)
    .toEqual([{ at_seconds: 70 }]);
  await ask("And now?", 2);
  expect((await requests()).map((request) => request.marks)).toEqual([
    "2 marks, in the paragraphs at [1:00], [2:00]",
    "1 mark, in the paragraphs at [1:00]",
  ]);
});

test("AI assistant: Send shows only once something is typed, and Shift+Enter adds a line", async ({ page }) => {
  await login(page, "ava");
  await openRecording(page);
  const box = page.getByRole("textbox", { name: "Ask about this transcript" });
  const send = page.getByRole("main").getByRole("button", { name: "Send" });
  await expect(send).toBeHidden();
  await box.fill("   ");
  await expect(send).toBeHidden();
  await box.fill("First line");
  await box.press("Shift+Enter");
  await box.pressSequentially("Second line");
  await expect(box).toHaveValue("First line\nSecond line");
  await expect(send).toBeVisible();
});

test("AI assistant: the conversation scrolls to the newest answer", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 500 });
  await login(page, "ava");
  await openRecording(page);
  const box = page.locator("[data-assistant-scroll]");
  const fromBottom = () => box.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
  for (let i = 0; i < 2; i++) {
    await page.getByRole("button", { name: "Action Items" }).click();
    await expect(page.getByText("AI is thinking...")).toHaveCount(0);
  }
  expect(await box.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  await expect.poll(fromBottom).toBeLessThan(2);
  // A saved conversation opens at its end.
  await page.reload();
  await expect.poll(fromBottom).toBeLessThan(2);
});

test("AI assistant shows an error when the backend fails", async ({ page }) => {
  await failAi(500);
  await login(page, "ava");
  await openRecording(page);
  await page.getByRole("button", { name: "Action Items" }).click();
  await expect(page.getByText("AI service error: 500")).toBeVisible();
});

test.describe("AI route security", () => {
  const body = (recordingId: string) => ({ recordingId, message: "Summarize this transcript" });

  test("rejects logged-out, cross-site, malformed and foreign-recording requests", async ({ page, playwright, baseURL }) => {
    const requests = await stubAi("should never be used");

    // Logged out
    const anon = await playwright.request.newContext({ baseURL });
    const loggedOut = await anon.post("/api/ai/chat", { data: body(ids.ava.recording) });
    expect(loggedOut.status()).toBe(401);
    await anon.dispose();

    await login(page, "ava");
    const api = page.request;

    // Another site posting with the user's cookies
    const crossSite = await api.post("/api/ai/chat", { data: body(ids.ava.recording), headers: { Origin: "https://evil.example" } });
    expect(crossSite.status()).toBe(403);

    // Not JSON / bad input
    expect((await api.post("/api/ai/chat", { form: { recordingId: ids.ava.recording, message: "x" } })).status()).toBe(415);
    expect((await api.post("/api/ai/chat", { data: { recordingId: "../etc", message: "x" } })).status()).toBe(400);
    expect((await api.post("/api/ai/chat", { data: { recordingId: ids.ava.recording, message: "x".repeat(2001) } })).status()).toBe(400);

    // Someone else's recording (alice's) reads as not found, and nothing reaches the AI
    const foreign = await api.post("/api/ai/chat", { data: body(ids.alice.biology) });
    expect(foreign.status()).toBe(404);
    expect(await requests()).toHaveLength(0);
  });
});
