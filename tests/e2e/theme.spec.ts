import { expect, test } from "@playwright/test";
import { login } from "./support/app";

test("the theme follows the system until one is chosen, and the choice survives a reload", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await login(page, "alice");
  await page.goto("/settings");
  const html = page.locator("html");
  await expect(page.getByRole("radio", { name: "System" })).toBeChecked();
  await expect(html).toHaveClass(/\bdark\b/);

  await page.emulateMedia({ colorScheme: "light" });
  await expect(html).not.toHaveClass(/\bdark\b/);

  await page.getByText("Dark", { exact: true }).click();
  await expect(html).toHaveClass(/\bdark\b/);
  // Only the script in <head> sets the class on a load, so this also shows that the CSP allows it.
  await page.reload();
  await expect(html).toHaveClass(/\bdark\b/);
  await expect(page.getByRole("radio", { name: "Dark" })).toBeChecked();
});
