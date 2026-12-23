import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { login, say } from "./support/app";
import { FIXED_NOW } from "./support/data";
import { AI_STUB_PORT } from "./support/env";
import { startRecording } from "./support/recording";

/** "Catch me up": the last few minutes of a live recording, summarized below its transcript. */

const URL = "**/api/ai/catch-up";
const ANSWER = `**Now:** why enzymes stop working when they get too hot.

- An enzyme fits one specific molecule, like a key in a lock.
- Heat changes the enzyme's shape, so the molecule no longer fits.
- This is called denaturing, and it usually can't be undone.
- Homework: read chapter 4 before Friday.`;
const SPEECH = [
  "Enzymes are proteins that speed up reactions in the cell, and each one works on a specific molecule that fits into its active site.",
  "When the temperature rises too far, the bonds that hold the protein in shape begin to break, and the active site changes its form.",
  "At that point the molecule no longer fits, and we say that the enzyme has been denatured.",
];

const button = (page: Page) => page.getByRole("button", { name: "Catch me up" });
const card = (page: Page) => page.getByRole("region", { name: /Last \d+ minutes|The lecture so far/ });
const closeButton = (page: Page) => page.getByRole("button", { name: "Close catch-up" });
/** The page's clock is frozen, so the recording's is moved on by hand. */
const at = (page: Page, seconds: number) => page.clock.setFixedTime(new Date(new Date(FIXED_NOW).getTime() + seconds * 1000));
const attach = async (page: Page, info: TestInfo, name: string) => void (await page.screenshot({ path: info.outputPath(`${name}.png`), animations: "disabled" }));

async function lecture(page: Page, seconds: number) {
  for (const [i, text] of SPEECH.entries()) {
    await at(page, seconds - 80 + i * 40);
    await say(page, text);
  }
  await expect(page.getByText(/^1\d:\d\d$/)).toBeVisible();
}

for (const [device, viewport] of Object.entries({ computer: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } })) {
  test(`catches up beside a running transcript, on a ${device}`, async ({ page }, info) => {
    let answer: () => void = () => {};
    let asked: { minutes: number }[] = [];
    await page.route(URL, async (route) => {
      asked = [...asked, route.request().postDataJSON()];
      await new Promise<void>((resolve) => (answer = resolve));
      await route.fulfill({ contentType: "text/plain; charset=utf-8", body: ANSWER });
    });
    await page.setViewportSize(viewport);
    await login(page, "uma");
    await startRecording(page, "Catching up");

    await say(page, "Welcome back everyone.");
    await expect(page.getByText("Welcome back everyone.")).toBeVisible();
    await expect(button(page)).toHaveCount(0); // too little to sum up
    await lecture(page, 910);
    await attach(page, info, `${device}-1-button`);

    await button(page).focus();
    await page.keyboard.press("Enter");
    await expect(card(page)).toBeFocused();
    await expect(card(page)).toHaveAccessibleName(/^Last 3 minutes · at 15:\d\d$/);
    // It stays in the row of controls, but gives way to the card on a phone.
    if (device === "phone") await expect(button(page)).toHaveCount(0);
    else await expect(button(page)).toHaveAttribute("aria-expanded", "true");
    await expect.poll(() => asked.length).toBe(1);
    await attach(page, info, `${device}-2-writing`);

    answer();
    await expect(card(page).getByRole("listitem")).toHaveCount(4);
    await expect(card(page).getByRole("status")).toHaveText("Your catch-up is ready.");
    await expect(page.getByRole("button", { name: "Further back" })).toBeInViewport({ ratio: 1 });
    await attach(page, info, `${device}-3-answer`);

    // The lecture carries on, with its controls in reach and nothing pushed off the screen.
    await say(page, "Now let us look at pH.");
    await expect(page.getByText("Now let us look at pH.")).toBeInViewport();
    await page.getByRole("button", { name: "Mark this moment" }).click();
    await page.getByRole("button", { name: "Mute microphone" }).click();
    await expect(page.getByRole("button", { name: "Mute microphone" })).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight])).toEqual([0, 0]);

    await page.getByRole("button", { name: "Further back" }).click();
    await expect(card(page)).toHaveAccessibleName(/^Last 10 minutes/);
    await expect.poll(() => asked.map((a) => a.minutes)).toEqual([3, 10]);
    answer();
    await expect(card(page).getByRole("listitem")).toHaveCount(4);
    await expect(page.getByRole("button", { name: "Further back" })).toHaveCount(0);

    await card(page).focus();
    await page.keyboard.press("Escape");
    await expect(card(page)).toHaveCount(0);
    await expect(button(page)).toBeFocused();

    if (device === "phone") return;
    await button(page).hover();
    await attach(page, info, `${device}-4-hover`);
    await button(page).click();
    await expect(card(page)).toBeVisible();
    await button(page).click(); // the same button closes it
    await expect(card(page)).toHaveCount(0);
  });
}

test("explains a failure and tries again", async ({ page }, info) => {
  let failing = true;
  await page.route(URL, (route) =>
    failing
      ? route.fulfill({ status: 429, json: { error: "You've used all of today's questions about recordings." } })
      : route.fulfill({ contentType: "text/plain; charset=utf-8", body: ANSWER }),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "uma");
  await startRecording(page, "Catching up fails");
  await lecture(page, 910);

  await button(page).click();
  await expect(card(page).getByRole("alert")).toContainText("today's questions");
  await attach(page, info, "phone-4-error");
  failing = false;
  await card(page).getByRole("button", { name: "Try again" }).click();
  await expect(card(page).getByRole("listitem")).toHaveCount(4);
  await closeButton(page).click();
  await expect(card(page)).toHaveCount(0);
});

test("sends the model the words just spoken", async ({ page }) => {
  await login(page, "uma");
  await startRecording(page, "Catching up for real");
  await lecture(page, 910);
  const last = `The final words are ${Date.now()}.`;
  await say(page, last);

  await button(page).click();
  await expect(card(page)).toContainText("Stub reply", { timeout: 20_000 });
  const requests = (await (await fetch(`http://127.0.0.1:${AI_STUB_PORT}/__stub/catch-up/requests`)).json()) as { transcript: string }[];
  expect(requests.some((r) => r.transcript.includes(last))).toBe(true);
});
