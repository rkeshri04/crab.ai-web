import type { Page } from "@playwright/test";

/**
 * Where there is room, the assistant is a panel that starts closed; this opens it
 * with its button. On a phone it is behind its tab, and there is no button.
 */
export async function openAssistant(page: Page) {
  await page.getByRole("main").getByRole("button", { name: /^Open AI assistant/ }).click();
}
