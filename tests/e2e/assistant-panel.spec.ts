import { expect, test, type Page } from "@playwright/test";
import { login } from "./support/app";
import { arrange, main } from "./support/arrange";
import { ids } from "./support/data";
import { openAssistant } from "./support/layout";

/** A wide page shows the assistant in a panel beside the transcript. */

const openButton = (page: Page) => main(page).getByRole("button", { name: /^Open AI assistant/ });
const closeButton = (page: Page) => main(page).getByRole("button", { name: "Close AI assistant" });
const handle = (page: Page) => main(page).getByRole("separator", { name: "Resize AI assistant" });
const textBox = (page: Page) => main(page).getByRole("textbox", { name: "Ask about this transcript" });
const transcript = (page: Page) => main(page).locator(".whitespace-pre-line");
const panel = (page: Page) => page.locator("#recording-panel-assistant");
const panelWidth = async (page: Page) => Math.round((await panel(page).boundingBox())!.width);

async function lectures(count = 1) {
  const data = await arrange(ids.nina.folder);
  const paths: string[] = [];
  for (let i = 0; i < count; i++) {
    const id = await data.recording(data.named(`Panel lecture ${i + 1}`), ids.nina.folder);
    await data.transcript(id, "The lecture goes on. ".repeat(400));
    paths.push(`/r/${id}`);
  }
  return paths;
}

async function openLecture(page: Page, path: string) {
  await page.goto(path);
  await expect(transcript(page)).toContainText("The lecture goes on.");
}

/** The open panel begins where the transcript's card has already ended. */
async function expectBeside(page: Page) {
  await expect
    .poll(async () => {
      const card = await main(page).getByRole("heading", { level: 1 }).evaluate((el) => el.closest(".bg-card")!.getBoundingClientRect().right);
      return (await panel(page).boundingBox())!.x - card;
    })
    .toBeGreaterThanOrEqual(0);
}

test("opens from its button, keeps the draft and closes again", async ({ page }) => {
  const [path] = await lectures();
  await login(page, "nina");
  await openLecture(page, path);

  // Closed the first time, with the transcript on the full page.
  await expect(textBox(page)).toBeHidden();
  await expect(main(page).getByRole("tab")).toHaveCount(0);
  await expect(openButton(page)).toBeInViewport({ ratio: 1 });
  expect(await main(page).evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
  // The last lines can be scrolled clear of the button.
  const clearance = await transcript(page).evaluate((el) => {
    const box = el.parentElement!;
    box.scrollTop = box.scrollHeight;
    return el.getBoundingClientRect().bottom;
  });
  expect(clearance).toBeLessThanOrEqual((await openButton(page).boundingBox())!.y);

  await openAssistant(page);
  await expect(textBox(page)).toBeFocused();
  await expect(openButton(page)).toBeHidden();
  await expectBeside(page);
  expect(await panelWidth(page)).toBe(380);

  await textBox(page).fill("Half a question");
  await closeButton(page).click();
  await expect(textBox(page)).toBeHidden();
  // All of it at once: buttons would otherwise linger while their visibility transitions.
  await expect(panel(page)).toHaveCSS("opacity", "0");
  await expect(openButton(page)).toBeFocused();

  await openButton(page).press("Enter");
  await expect(textBox(page)).toHaveValue("Half a question");
  await textBox(page).press("Escape");
  await expect(textBox(page)).toBeHidden();
  await expect(openButton(page)).toBeFocused();
});

test("is resized by mouse and keyboard, and remembered", async ({ page }) => {
  const [first, second] = await lectures(2);
  await login(page, "nina");
  await openLecture(page, first);
  await openAssistant(page);
  // Sliding in: the handle isn't where it will be until that has ended.
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState === "finished"));
  await expect(handle(page)).toHaveAttribute("aria-valuenow", "380");
  await expect(handle(page)).toHaveAttribute("aria-valuemin", "320");
  // The page area beside the 288px sidebar, less what the transcript keeps.
  await expect(handle(page)).toHaveAttribute("aria-valuemax", "752");

  const box = (await handle(page).boundingBox())!;
  const x = box.x + box.width / 2;
  await page.mouse.move(x, 400);
  await page.mouse.down();
  await page.mouse.move(x - 120, 400, { steps: 5 });
  await expect(handle(page)).toHaveAttribute("aria-valuenow", "500");
  expect(await panelWidth(page)).toBe(500);
  await expectBeside(page);
  await page.mouse.up();
  expect(await page.evaluate(() => getSelection()!.toString())).toBe("");

  await handle(page).focus();
  await page.keyboard.press("ArrowLeft");
  expect(await panelWidth(page)).toBe(516);
  await page.keyboard.press("End");
  expect(await panelWidth(page)).toBe(752);
  await page.keyboard.press("Home");
  expect(await panelWidth(page)).toBe(320);
  await page.keyboard.press("ArrowLeft");
  expect(await panelWidth(page)).toBe(336);

  // Another recording, then a reload: open, and as wide.
  await openLecture(page, second);
  await expect(textBox(page)).toBeVisible();
  expect(await panelWidth(page)).toBe(336);
  // A panel that is there on arrival doesn't take the focus.
  await expect(textBox(page)).not.toBeFocused();

  // The server's HTML is already right, before any script has run.
  const html = await (await page.request.get(first)).text();
  expect(html).toContain("--panel-width:336px");
  expect(html).toContain("wide-page:visible");

  await closeButton(page).click();
  await openLecture(page, first);
  await expect(openButton(page)).toBeVisible();
  await expect(textBox(page)).toBeHidden();
});

test("gives way to tabs in a small window, and comes back as it was", async ({ page }) => {
  const [path] = await lectures();
  await login(page, "nina");
  await openLecture(page, path);
  await openAssistant(page);
  await handle(page).focus();
  await page.keyboard.press("End");
  await textBox(page).fill("Kept across widths");

  // Narrower, but with room for both: the chosen width is cut to what fits.
  await page.setViewportSize({ width: 1100, height: 800 });
  await expect.poll(() => panelWidth(page)).toBe(412);
  await expectBeside(page);

  await page.setViewportSize({ width: 900, height: 800 });
  await expect(main(page).getByRole("tab", { name: "Transcript" })).toHaveAttribute("aria-selected", "true");
  await expect(textBox(page)).toBeHidden();
  await expect(openButton(page)).toBeHidden();
  await expect(handle(page)).toBeHidden();

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(textBox(page)).toHaveValue("Kept across widths");
  await expect.poll(() => panelWidth(page)).toBe(752);
});

test("the button of a closed panel shows that an answer is being written, then that it is there", async ({ page }) => {
  const [path] = await lectures();
  await login(page, "nina");
  await openLecture(page, path);
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  // Answered in the browser, so the AI stub other specs configure isn't involved.
  await page.route("**/api/ai/chat", async (route) => {
    await released;
    await route.fulfill({ contentType: "text/plain", body: "The stubbed answer." });
  });

  await openAssistant(page);
  await textBox(page).fill("Why do cells divide?");
  await textBox(page).press("Enter");
  await expect(main(page).getByText("AI is thinking...")).toBeVisible();
  await closeButton(page).click();
  await expect(openButton(page)).toHaveAccessibleName("Open AI assistant, thinking");
  await expect(openButton(page).locator("[data-thinking]")).toBeVisible();
  // One after the other, not all at once.
  const delays = await openButton(page).locator("[data-thinking] > span").evaluateAll((dots) => dots.map((dot) => getComputedStyle(dot).animationDelay));
  expect(delays).toEqual(["0s", "0.15s", "0.3s"]);

  // Usually while the panel is still sliding out, which must not count as having seen the answer.
  release();
  await expect(openButton(page)).toHaveAccessibleName("Open AI assistant, new answer");
  await expect(openButton(page).locator("[data-thinking]")).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "New answer from the assistant" })).toHaveCount(1);

  await openAssistant(page);
  await expect(main(page).getByText("The stubbed answer.")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "New answer" })).toHaveCount(0);
  await closeButton(page).click();
  await expect(openButton(page)).toHaveAccessibleName("Open AI assistant");
});
