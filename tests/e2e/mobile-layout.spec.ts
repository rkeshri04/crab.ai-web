import { expect, test, type Locator } from "@playwright/test";
import { chooseFromAccountMenu, login, openFolder } from "./support/app";
import { arrange } from "./support/arrange";
import { deepFolderName, ids } from "./support/data";
import { adminClient, startRecording } from "./support/recording";

/** On a phone the page gets the full width, and the sidebar opens from a menu. */
test.use({ viewport: { width: 390, height: 844 } });

test("the menu opens, navigates and closes", async ({ page }) => {
  await login(page, "alice");
  await expect(page.getByRole("complementary")).toHaveCount(0);
  const main = await page.getByRole("main").boundingBox();
  expect(main!.width).toBe(390);

  const open = page.getByRole("button", { name: "Open menu" });
  const menu = page.getByRole("dialog", { name: "Menu" });
  await open.click();
  await menu.getByRole("button", { name: "Intro to Biology", exact: true }).click();
  await expect(menu).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Intro to Biology" })).toBeVisible();

  await open.click();
  await menu.getByRole("button", { name: "Close menu" }).click();
  await expect(menu).toHaveCount(0);
});

test("the account menu works inside the phone menu", async ({ page }) => {
  await login(page, "alice");
  await page.getByRole("button", { name: "Open menu" }).click();
  await chooseFromAccountMenu(page, "Settings");
  await expect(page.getByRole("dialog", { name: "Menu" })).toHaveCount(0);
  await expect(page).toHaveURL("/settings");
});

test("the menu closes when the window becomes wide", async ({ page }) => {
  await login(page, "alice");
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.setViewportSize({ width: 1200, height: 800 });
  await expect(page.getByRole("dialog", { name: "Menu" })).toHaveCount(0);
  await expect(page.getByRole("complementary")).toBeVisible();
});

test("the dashboard and a recording fit the screen", async ({ page }) => {
  await login(page, "alice");
  await expect(page.getByRole("button", { name: "New Recording" })).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  await page.getByRole("main").getByText("Intro to Biology").click();
  // Wait for the real transcript so the height check measures the loaded card, not the loading state.
  const transcript = page.getByRole("main").locator(".whitespace-pre-line");
  await expect(transcript).toContainText("Welcome to introduction to biology");
  // The two rows that are the widest on this page.
  for (const text of [page.getByText("Duration:"), page.getByRole("button", { name: "Clean Text" })]) {
    await text.scrollIntoViewIfNeeded();
    await expect(text).toBeInViewport({ ratio: 1 });
  }
  // Short transcripts hug their text instead of reserving a full screen of empty space.
  const textBox = (await transcript.boundingBox())!;
  const cardBox = await transcript.evaluate((el) => {
    const rect = el.closest(".bg-card")!.getBoundingClientRect();
    return { y: rect.y, height: rect.height };
  });
  expect(cardBox.y + cardBox.height - (textBox.y + textBox.height)).toBeLessThanOrEqual(32);
});

test("a deeply nested folder fits the screen, and the menu leads to it", async ({ page }) => {
  await login(page, "dana");
  await page.goto(`/f/${ids.dana.chain[9]}`);
  const main = page.getByRole("main");
  const crumbs = main.getByRole("navigation", { name: "Breadcrumb" });
  await expect(crumbs.getByRole("button", { name: deepFolderName(9) })).toBeVisible();
  const width = () => page.evaluate(() => document.documentElement.scrollWidth);
  expect(await width()).toBe(390);
  await crumbs.getByRole("button", { name: "Show the full path" }).click();
  await expect(crumbs.getByRole("button", { name: deepFolderName(2) })).toBeVisible();
  expect(await width()).toBe(390);

  // A folder in a crumb's menu opens in place.
  await crumbs.getByRole("button", { name: deepFolderName(2) }).click();
  await page.getByRole("menuitem", { name: deepFolderName(3) }).click();
  await expect(page.getByRole("menuitem", { name: `Open ${deepFolderName(3)}` })).toBeVisible();
  expect(await width()).toBe(390);
  await page.keyboard.press("Escape");

  // The folders leading to the open one are expanded.
  await page.getByRole("button", { name: "Open menu" }).click();
  const menu = page.getByRole("dialog", { name: "Menu" });
  await expect(menu.getByRole("button", { name: deepFolderName(10), exact: true })).toHaveAttribute("aria-current", "page");
  await menu.getByRole("button", { name: deepFolderName(8), exact: true }).click();
  await expect(menu).toHaveCount(0);
  await expect(page).toHaveURL(`/f/${ids.dana.chain[7]}`);
});

test("the live recording screen fits, even with a long title", async ({ page }) => {
  await login(page, "uma");
  await startRecording(page, "Organic chemistry, reaction mechanisms and a very long title");
  for (const control of [page.getByRole("button", { name: "Stop & Save" }), page.getByRole("combobox", { name: "Spoken language" })]) {
    await expect(control).toBeInViewport({ ratio: 1 });
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("choosing among deeply nested folders fits the screen", async ({ page }) => {
  await login(page, "dana");
  await page.goto(`/f/${ids.dana.chain[9]}`);
  await page.getByRole("button", { name: "New Recording" }).click();
  const saveTo = page.getByRole("combobox", { name: "Save to" });
  await expect(saveTo).toBeInViewport({ ratio: 1 });
  // The folder's own name is what stays readable.
  await expect(saveTo.getByText(deepFolderName(10))).toBeInViewport();
  await saveTo.click();
  const list = await page.getByRole("listbox").boundingBox();
  expect(list!.x).toBeGreaterThanOrEqual(0);
  expect(list!.x + list!.width).toBeLessThanOrEqual(390);
});

/** The dialog spans the screen and sits on its bottom edge, once it has slid in. */
async function expectBottomSheet(dialog: Locator) {
  await expect
    .poll(async () => {
      const box = await dialog.boundingBox();
      return box && { x: Math.round(box.x), width: Math.round(box.width), bottom: Math.round(box.y + box.height) };
    })
    .toEqual({ x: 0, width: 390, bottom: 844 });
}

test("the chat pages fit the screen, and the menu leads to them", async ({ page }) => {
  const data = await arrange(ids.chet.recording, "recordings");
  const title = data.named("Unbrokenchattitlethatcannotwrapanywhereonitsownatallhoweverlong");
  const id = await data.chat(title, ["Averyveryveryveryveryveryveryveryveryveryveryveryveryveryverylongword", `\`${"x".repeat(200)}\` https://example.com/${"y".repeat(200)}`]);
  await login(page, "chet");
  const width = () => page.evaluate(() => document.documentElement.scrollWidth);
  const menu = page.getByRole("dialog", { name: "Menu" });
  const main = page.getByRole("main");

  await page.getByRole("button", { name: "Open menu" }).click();
  await menu.getByRole("button", { name: "Chat", exact: true }).click();
  await expect(menu).toHaveCount(0);
  await expect(page).toHaveURL("/chat");
  for (const control of [main.getByRole("textbox", { name: "Message" }), main.getByRole("button", { name: "Send" })]) {
    await expect(control).toBeInViewport({ ratio: 1 });
  }
  await expect(main.getByRole("link", { name: title })).toBeVisible();
  expect(await width()).toBe(390);

  await main.getByRole("link", { name: title }).click();
  await expect(page).toHaveURL(`/c/${id}`);
  await expect(main.getByRole("log")).toBeVisible();
  for (const control of [main.getByRole("textbox", { name: "Message" }), main.locator("header").getByRole("button", { name: `Actions for ${title}` })]) {
    await expect(control).toBeInViewport({ ratio: 1 });
  }
  expect(await width()).toBe(390);
  expect(await main.locator("[data-chat-scroll]").evaluate((box) => box.scrollWidth - box.clientWidth)).toBe(0);

  await main.locator("header").getByRole("button", { name: `Actions for ${title}` }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expectBottomSheet(page.getByRole("dialog", { name: `Delete ${title}?` }));
  expect(await width()).toBe(390);
});

test("the mention menu fits the screen, above or below the composer", async ({ page }) => {
  const data = await arrange(ids.chet.recording, "recordings");
  const name = data.named("Unbrokenfoldernamethatcannotwrapanywhereonitsownatall");
  await data.folder(name);
  const id = await data.chat(data.named("Mentioning"), ["Question", "Answer"]);
  await login(page, "chet");
  const main = page.getByRole("main");
  const composer = main.getByRole("textbox", { name: "Message" });
  const option = main.getByRole("option", { name });

  for (const path of ["/chat", `/c/${id}`]) {
    await page.goto(path);
    await composer.fill(`@${name}`);
    await expect(option).toBeInViewport({ ratio: 1 });
    const list = (await main.getByRole("listbox").boundingBox())!;
    expect(list.x).toBeGreaterThanOrEqual(0);
    expect(list.x + list.width).toBeLessThanOrEqual(390);
    await option.click();
    await expect(main.getByRole("button", { name: `Remove ${name}` })).toBeInViewport({ ratio: 1 });
    await expect(main.getByRole("button", { name: "Send" })).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  }
});

test("dialogs are bottom sheets", async ({ page }) => {
  await login(page, "uma");

  await page.getByRole("button", { name: "New Folder" }).click();
  await expectBottomSheet(page.getByRole("dialog", { name: "Create new folder" }));
  await page.keyboard.press("Escape");

  await openFolder(page, "Reliability");
  await page.getByRole("button", { name: "New Recording" }).click();
  await expectBottomSheet(page.getByRole("dialog", { name: "New Recording" }));
  await page.keyboard.press("Escape");

  await startRecording(page, "Sheets");
  await page.getByRole("button", { name: "Stop & Save" }).click();
  const stop = page.getByRole("dialog", { name: "Stop recording?" });
  await expectBottomSheet(stop);
  await stop.getByRole("button", { name: "Continue recording" }).click();

  await page.goBack();
  const leave = page.getByRole("dialog", { name: "Leave this recording?" });
  await expectBottomSheet(leave);
  // Tapping above the sheet dismisses it.
  await page.mouse.click(195, 40);
  await expect(leave).toHaveCount(0);
});

test("Trash fits the screen, and its dialogs are bottom sheets", async ({ page }) => {
  const data = await arrange(ids.fern.anchor);
  const deep = data.named("A deleted folder with a name that goes on and on and on");
  const loose = data.named("Unbrokenrecordingtitlethatcannotwrapanywhereonitsownatall");
  const outer = await data.folder(data.named("An outer folder with a long name"));
  await data.trashed("folders", await data.folder(deep, outer));
  await data.trashed("recordings", await data.recording(loose, outer));
  const kept = data.named("Kept");
  await data.recording(kept, null);
  await login(page, "fern");
  const width = () => page.evaluate(() => document.documentElement.scrollWidth);

  // From the recording's card.
  await page.getByRole("button", { name: `Actions for ${kept}`, exact: true }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  const confirm = page.getByRole("dialog", { name: `Delete ${kept}?` });
  await expectBottomSheet(confirm);
  await confirm.getByRole("button", { name: "Cancel" }).click();

  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("dialog", { name: "Menu" }).getByRole("button", { name: "Trash", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Trash" })).toBeVisible();
  for (const name of [`Restore ${deep}`, `Delete ${loose} forever`]) {
    const button = page.getByRole("button", { name, exact: true });
    await button.scrollIntoViewIfNeeded();
    await expect(button).toBeInViewport({ ratio: 1 });
  }
  expect(await width()).toBe(390);

  for (const [open, title] of [
    [`Delete ${loose} forever`, `Delete ${loose} forever?`],
    ["Empty Trash", "Empty Trash?"],
  ]) {
    await page.getByRole("button", { name: open, exact: true }).click();
    const dialog = page.getByRole("dialog", { name: title });
    await expectBottomSheet(dialog);
    expect(await width()).toBe(390);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toHaveCount(0);
  }
});

test.describe("on a touch screen", () => {
  // No hover: the sidebar's dots can't wait for it.
  test.use({ hasTouch: true, isMobile: true });

  test("the dots show without hover, and their dialogs are bottom sheets", async ({ page }) => {
    await login(page, "alice");
    const openMenu = page.getByRole("button", { name: "Open menu" });
    const menu = page.getByRole("dialog", { name: "Menu" });
    expect(await page.evaluate(() => matchMedia("(hover: none)").matches)).toBe(true);

    for (const [item, title] of [
      ["Rename", "Rename folder"],
      ["Move to…", "Move Seminars"],
      ["Delete", "Delete Seminars?"],
    ]) {
      await openMenu.tap();
      const dots = menu.getByRole("button", { name: "Actions for Seminars", exact: true });
      await expect(dots).toHaveCSS("opacity", "1");
      await expect(menu.getByRole("button", { name: "Actions for Ethics Seminar", exact: true })).toHaveCSS("opacity", "1");
      await dots.tap();
      await page.getByRole("menuitem", { name: item, exact: true }).tap();
      // The phone menu closes; the dialog stays.
      await expect(menu).toHaveCount(0);
      const dialog = page.getByRole("dialog", { name: title });
      await expectBottomSheet(dialog);
      await dialog.getByRole("button", { name: "Cancel" }).tap();
      await expect(dialog).toHaveCount(0);
    }
    // Nothing is left blocking the page.
    await openMenu.tap();
    await expect(menu).toBeVisible();
  });

  test("a folder is renamed from the phone menu", async ({ page }) => {
    const admin = adminClient();
    const anchor = await admin.from("folders").select("user_id").eq("id", ids.fern.anchor).single().throwOnError();
    const name = `Phone ${Date.now()}`;
    await admin.from("folders").insert({ user_id: anchor.data!.user_id, name }).throwOnError();
    await login(page, "fern");

    await page.getByRole("button", { name: "Open menu" }).tap();
    await page.getByRole("button", { name: `Actions for ${name}`, exact: true }).last().tap();
    await page.getByRole("menuitem", { name: "Rename" }).tap();
    const dialog = page.getByRole("dialog", { name: "Rename folder" });
    await dialog.getByLabel("Folder name").fill(`${name} renamed`);
    await dialog.getByRole("button", { name: "Rename", exact: true }).tap();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("main").getByRole("link", { name: `${name} renamed` })).toBeVisible();
  });

  test("a deep folder's menu and move dialog fit the screen", async ({ page }) => {
    await login(page, "dana");
    await page.goto(`/f/${ids.dana.chain[8]}`);
    const main = page.getByRole("main");
    const width = () => page.evaluate(() => document.documentElement.scrollWidth);
    const dots = main.getByRole("button", { name: `Actions for ${deepFolderName(9)}`, exact: true });
    await expect(dots).toBeInViewport({ ratio: 1 });
    // The dots and both actions share one row.
    const tops = await Promise.all(
      [dots, main.getByRole("button", { name: "New Folder" }), main.getByRole("button", { name: "New Recording" })].map(async (control) => {
        await expect(control).toBeInViewport({ ratio: 1 });
        const box = (await control.boundingBox())!;
        return Math.round(box.y + box.height / 2);
      }),
    );
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(1);
    expect(await width()).toBe(390);

    await dots.tap();
    await expect(page.getByRole("menu")).toBeInViewport({ ratio: 1 });
    await page.getByRole("menuitem", { name: "Move to…" }).tap();
    const dialog = page.getByRole("dialog", { name: `Move ${deepFolderName(9)}` });
    await expectBottomSheet(dialog);
    for (const control of [dialog.getByRole("combobox", { name: "Move to" }), dialog.getByRole("button", { name: "Move", exact: true })]) {
      await expect(control).toBeInViewport({ ratio: 1 });
    }
    expect(await width()).toBe(390);
  });
});

test.describe("recording detail layout on tablet widths", () => {
  for (const [width, height, expectedLayout] of [
    [768, 1024, "stacked"],
    [820, 1180, "stacked"],
    [1024, 768, "stacked"],
    [1120, 800, "side-by-side"],
  ] as const) {
    test(`renders ${expectedLayout} at ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await login(page, "alice");
      await page.getByRole("main").getByText("Intro to Biology").click();
      const main = page.getByRole("main");
      const title = main.getByRole("heading", { name: "Intro to Biology" });
      const assistant = main.getByRole("heading", { name: "AI Assistant" });
      await expect(title).toBeVisible();
      await expect(assistant).toBeVisible();
      await expect(main.getByText(/Transcript generated on .+/)).toBeVisible();
      await expect(page.getByRole("complementary")).toBeVisible();

      const titleBox = (await title.boundingBox())!;
      const assistantBox = (await assistant.boundingBox())!;
      const cardHeights = await Promise.all(
        [title, assistant].map((el) => el.evaluate((node) => node.closest(".bg-card")!.getBoundingClientRect().height)),
      );
      if (expectedLayout === "stacked") {
        expect(assistantBox.y).toBeGreaterThan(titleBox.y + titleBox.height);
        expect(Math.abs(assistantBox.x - titleBox.x)).toBeLessThanOrEqual(2);
        const transcript = main.locator(".whitespace-pre-line");
        await expect(transcript).toContainText("Welcome to introduction to biology");
        const textBox = (await transcript.boundingBox())!;
        const transcriptCard = await transcript.evaluate((el) => {
          const rect = el.closest(".bg-card")!.getBoundingClientRect();
          return { y: rect.y, height: rect.height };
        });
        expect(transcriptCard.y + transcriptCard.height - (textBox.y + textBox.height)).toBeLessThanOrEqual(32);
      } else {
        expect(assistantBox.x).toBeGreaterThan(titleBox.x);
        expect(Math.abs(assistantBox.y - titleBox.y)).toBeLessThanOrEqual(2);
        expect(Math.abs(cardHeights[0] - cardHeights[1])).toBeLessThanOrEqual(1);
      }

      // Neither <main> nor the recording metadata card should overflow horizontally.
      expect(await main.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      const metaOverflow = await main.getByText("Duration:").evaluate((el) => {
        const card = el.closest(".bg-card");
        if (!card) throw new Error("Expected transcript card ancestor");
        return card.scrollWidth - card.clientWidth;
      });
      expect(metaOverflow).toBe(0);
    });
  }
});
