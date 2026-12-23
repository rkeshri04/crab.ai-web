import { expect, test } from "@playwright/test";
import { chooseFromAccountMenu, login, openFolder, prepare, say, shot } from "./support/app";
import { ids, transcripts } from "./support/data";
import { openAssistant } from "./support/layout";

/**
 * Visual regression tests. Every screen is compared against the committed
 * screenshots in tests/e2e/__baseline__/ (re-capture with `pnpm e2e:baseline` after an
 * intended UI change). Runs at desktop (1440x900) and mobile (390x844); see
 * playwright.config.ts.
 */


test.describe("logged out", () => {
  test("landing: sign in", async ({ page }) => {
    await prepare(page);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Welcome to Crab.ai" })).toBeVisible();
    await shot(page, "landing-sign-in");
  });

  test("landing: sign up", async ({ page }) => {
    await prepare(page);
    await page.goto("/");
    await page.getByRole("button", { name: "New here? Create an account" }).click();
    await expect(page.getByRole("button", { name: "Create account" })).toBeVisible();
    await shot(page, "landing-sign-up");
  });

  test("404", async ({ page }) => {
    await prepare(page);
    await page.goto("/this-page-does-not-exist");
    await expect(page.getByText("Oops! Page not found")).toBeVisible();
    await shot(page, "not-found");
  });
});

test.describe("logged in", () => {
  test("dashboard with no folders", async ({ page }) => {
    await login(page, "erin");
    await expect(page.getByText("Create a folder first")).toBeVisible();
    await shot(page, "dashboard-empty");
  });

  test("dashboard with folders and recordings", async ({ page }) => {
    await login(page, "alice");
    await expect(page.getByRole("main").getByText("Intro to Biology")).toBeVisible();
    await shot(page, "dashboard");
  });

  test("folder", async ({ page }) => {
    await login(page, "alice");
    await openFolder(page, "Lectures");
    await page.mouse.move(0, 0); // off the card that is now where the clicked one was
    await shot(page, "folder");
  });

  test("new folder modal", async ({ page }) => {
    await login(page, "alice");
    await page.getByRole("button", { name: "New Folder" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await shot(page, "modal-new-folder");
  });

  test("new recording modal", async ({ page }) => {
    await login(page, "alice");
    await openFolder(page, "Lectures");
    await page.getByRole("button", { name: "New Recording" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await shot(page, "modal-new-recording");
  });

  test("recording detail with chat history", async ({ page }) => {
    await login(page, "alice");
    await page.getByRole("main").getByText("Intro to Biology").click();
    await expect(page.getByText("For next week, read chapter two")).toBeVisible();
    // A phone shows one part at a time and a wide screen a panel: this capture is of the conversation.
    const narrow = page.viewportSize()!.width < 768;
    if (narrow) await page.getByRole("tab", { name: "Assistant" }).click();
    else await openAssistant(page);
    await expect(page.getByRole("heading", { name: "Key points" })).toBeVisible();
    await page.mouse.move(0, 0); // off the panel that is now where the button was
    await shot(page, "recording-detail-chat", { asShown: true });
  });

  test("recording detail without chat", async ({ page }) => {
    await login(page, "alice");
    await page.getByRole("main").getByText("Cell Structure").click();
    // Wait for the transcript too: "No conversation yet" also shows while it loads.
    await expect(page.getByText(transcripts.cells[0])).toBeVisible();
    // The transcript alone: the assistant is behind its tab or its button.
    await expect(page.getByText("No conversation yet. Ask a question!")).toBeHidden();
    await shot(page, "recording-detail-empty-chat", { asShown: true });
  });

  test("chat: a new question, with the recent chats", async ({ page }) => {
    await login(page, "alice");
    await page.goto("/chat");
    await expect(page.getByRole("region", { name: "Recent chats" }).getByText("last week")).toBeVisible();
    await shot(page, "chat-home", { asShown: true });
  });

  test("chat: a saved conversation", async ({ page }) => {
    await login(page, "alice");
    await page.goto(`/c/${ids.alice.comparedChat}`);
    await expect(page.getByRole("log").getByRole("button", { name: "Intro to Biology" })).toBeVisible();
    // Inside the log: while the page streams in, a hidden copy of it is in the document too.
    await expect(page.getByRole("log").getByText("Used 3 recordings · 1 shortened")).toBeVisible();
    await shot(page, "chat-conversation", { asShown: true });
  });

  test("chat: the mention menu, with one mention chosen", async ({ page }) => {
    await login(page, "alice");
    await page.goto("/chat");
    const composer = page.getByRole("textbox", { name: "Message" });
    // By keyboard, so that no pointer is left over an option.
    await composer.pressSequentially("@Seminars");
    await composer.press("Enter");
    await composer.pressSequentially("Compare with @");
    await expect(page.getByRole("option", { name: "Lectures Home", exact: true })).toBeVisible();
    await shot(page, "chat-mention-menu", { asShown: true });
  });

  test("planner: timeline", async ({ page }) => {
    await login(page, "alice");
    await page.goto("/planner");
    await expect(page.getByRole("main").getByRole("list", { name: "This week" })).toBeVisible();
    await expect(page.getByRole("main").getByText("2 lectures not checked yet")).toBeVisible();
    await shot(page, "planner-timeline");
  });

  test("planner: calendar", async ({ page }) => {
    await login(page, "alice");
    await page.goto("/planner");
    await page.getByRole("main").getByRole("button", { name: "Calendar", exact: true }).click();
    await expect(page.getByRole("main").getByRole("heading", { name: "January 2026" })).toBeVisible();
    await page.mouse.move(0, 0); // off whatever is now under the button
    await shot(page, "planner-calendar");
  });

  test("planner: an item's details", async ({ page }) => {
    await login(page, "alice");
    await page.goto("/planner");
    // By keyboard, so that no pointer is left over the panel.
    await page.getByRole("main").getByRole("button", { name: "Biology midterm", exact: true }).press("Enter");
    await expect(page.getByRole("dialog").getByRole("list", { name: "Exam hints" })).toBeVisible();
    // The panel is sized against the screen.
    await shot(page, "planner-item", { asShown: true });
  });

  test("settings", async ({ page, viewport }) => {
    await login(page, "alice");
    if (viewport!.width < 768) await page.getByRole("button", { name: "Open menu" }).click();
    await chooseFromAccountMenu(page, "Settings");
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await shot(page, "settings");
  });

  test("usage dialog", async ({ page, viewport }) => {
    await login(page, "alice");
    // The dialog names the next monthly reset, which would change the screenshot.
    await page.clock.setFixedTime(new Date("2026-12-12T12:00:00Z"));
    if (viewport!.width < 768) await page.getByRole("button", { name: "Open menu" }).click();
    await chooseFromAccountMenu(page, "Usage");
    await expect(page.getByRole("dialog").getByRole("list", { name: "Usage" })).toBeVisible();
    await shot(page, "modal-usage", { asShown: true });
  });

  test("empty Trash", async ({ page }) => {
    await login(page, "erin");
    await page.goto("/trash");
    await expect(page.getByRole("main").getByText("Trash is empty.")).toBeVisible();
    await shot(page, "trash-empty");
  });

  test("Trash with deleted items", async ({ page }) => {
    await login(page, "alice");
    // What was seeded was deleted relative to the real time, so the days left are too.
    await page.clock.setFixedTime(new Date());
    await page.goto("/trash");
    await expect(page.getByText("28 days left")).toBeVisible();
    await shot(page, "trash");
  });

  test("menu on small screens", async ({ page, viewport }) => {
    test.skip(viewport!.width >= 768, "wide screens always show the sidebar");
    await login(page, "alice");
    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(page.getByRole("dialog", { name: "Menu" })).toBeVisible();
    await shot(page, "menu");
  });

  test("live session and stop dialog", async ({ page }, testInfo) => {
    // A session creates a "recording" row, so each viewport uses its own user.
    await login(page, testInfo.project.name === "mobile" ? "sessionMobile" : "sessionDesktop");
    await openFolder(page, "Recordings");
    await page.getByRole("button", { name: "New Recording" }).click();
    await page.getByLabel("Recording Title").fill("Visual Session");
    await page.getByRole("button", { name: "Start Transcribing" }).click();
    await expect(page.getByText("Listening...")).toBeVisible();

    // The timer changes constantly, so it's masked. The wave stays flat: there is no microphone.
    const volatile = [page.getByText(/^\d\d:\d\d$/)];
    await shot(page, "session-listening", { mask: volatile });

    await say(page, "Today we will talk about photosynthesis and how plants make energy from light.");
    await expect(page.getByText("photosynthesis")).toBeVisible();
    await shot(page, "session-transcribing", { mask: volatile });

    await page.getByRole("button", { name: "Stop & Save" }).click();
    await expect(page.getByRole("dialog", { name: "Stop recording?" })).toBeVisible();
    await shot(page, "session-stop-dialog", { mask: volatile });
  });
});
