import { devices, expect, test, type Page } from "@playwright/test";
import { login, say, stubChatAi } from "./support/app";
import { arrange, folderCard, heading, main } from "./support/arrange";
import { ids } from "./support/data";
import { startRecording } from "./support/recording";

/** The site inside the iOS app (nextshell), which is recognized by its user agent. A recorder stands in for the native side. */
test.use({ viewport: { width: 390, height: 700 }, userAgent: `${devices["iPhone 14 Pro"].userAgent} NextShell/1` });

type Message = { type: string; path?: string; title?: string; name?: string; data?: unknown };
type AppWindow = { __sent: Message[]; ReactNativeWebView: { postMessage(message: string): void } };

test.beforeEach(({ page }) =>
  page.addInitScript(() => {
    const app = window as unknown as AppWindow;
    app.__sent = [];
    app.ReactNativeWebView = { postMessage: (message) => void app.__sent.push(JSON.parse(message)) };
  }),
);

const sent = (page: Page, type: string) =>
  page.evaluate((wanted) => (window as unknown as AppWindow).__sent.filter((message) => message.type === wanted), type);

/** What the app delivers to a page. */
const deliver = (page: Page, message: object) =>
  page.evaluate((detail) => void window.dispatchEvent(new CustomEvent("nextshell:message", { detail })), message);

test("the app hears who is there and the theme's colours, and the top bar is gone", async ({ page }) => {
  await login(page, "alice");
  await expect(page.locator("html")).toHaveAttribute("data-native", "");
  await expect(page.getByRole("button", { name: "Open menu" })).toBeHidden();
  await expect.poll(async () => (await sent(page, "session")).at(-1)).toMatchObject({ signedIn: true });
  await expect.poll(async () => (await sent(page, "theme")).at(-1)).toMatchObject({ isDark: false, colors: { background: "#f0f2f6" } });
});

test("signed out, the form fits the first screen and asks for a saved password", async ({ page }) => {
  await page.goto("/");
  await expect.poll(async () => (await sent(page, "session")).at(-1)).toMatchObject({ signedIn: false });
  await expect(page.getByRole("heading", { name: "Welcome to Crab.ai" })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("link", { name: "Privacy Policy" })).toBeInViewport({ ratio: 1 });
  await expect(page.getByPlaceholder("Email")).toHaveAttribute("autocomplete", "username");
  await expect(page.getByPlaceholder("Password")).toHaveAttribute("autocomplete", "current-password");
});

test("a card asks the app for a new screen and leaves this page where it is", async ({ page }) => {
  await login(page, "alice");
  await folderCard(page, "Lectures").click();
  await expect.poll(() => sent(page, "navigate")).toEqual([{ type: "navigate", path: `/f/${ids.alice.lectures}` }]);
  await expect(page).toHaveURL("/");
});

test("a recording starts in the page that was handed it, on the whole screen", async ({ page }) => {
  await login(page, "riley");
  await page.goto(`/f/${ids.riley.folder}`);
  await startRecording(page, "In the app");
  await expect(page).toHaveURL("/recording");
  await say(page, "still the same page");
  await expect(page.getByText("still the same page")).toBeVisible();
  expect((await sent(page, "fullScreen")).at(-1)).toMatchObject({ isFullScreen: true });
  expect((await sent(page, "navigate")).map(({ path }) => path)).not.toContain("/recording");
});

test("a new chat shows its answer in the page that asked, with a way back", async ({ page }) => {
  const data = await arrange(ids.chet.recording, "recordings");
  await stubChatAi({ reply: "Light becomes sugar." });
  await login(page, "chet");
  await page.goto("/chat");
  await main(page).getByRole("textbox", { name: "Message" }).fill(data.named("In the app?"));
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/c\//);
  await expect(main(page).getByText("Light becomes sugar.")).toBeVisible();
  // The app's other screens are told, so that their lists show it.
  expect((await sent(page, "broadcast")).map(({ name }) => name)).toContain("chats");

  const back = main(page).getByRole("button", { name: "Back", exact: true });
  await expect(back).toHaveCount(0);
  await deliver(page, { type: "screen", canGoBack: true });
  await back.click();
  await expect.poll(async () => (await sent(page, "back")).length).toBe(1);
});

test("a change in another screen shows here", async ({ page }) => {
  await login(page, "nina");
  const data = await arrange(ids.nina.folder);
  const name = data.named("From another screen");
  await data.folder(name);
  await expect(folderCard(page, name)).toHaveCount(0);
  await deliver(page, { type: "broadcast", name: "dashboard", data: "another page" });
  await expect(folderCard(page, name)).toBeVisible();
  await expect(heading(page, name)).toHaveCount(0);
});
