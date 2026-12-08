import { expect, test } from "@playwright/test";
import { accountButton, chooseFromAccountMenu, login, loginViaForm, prepare } from "./support/app";
import { ids, users } from "./support/data";
import { isRemote } from "./support/env";

test("email sign-in lands on the dashboard", async ({ page }) => {
  await loginViaForm(page, "alice"); // waits for the dashboard greeting
  await expect(page.getByText("Manage your voice notes and transcripts.")).toBeVisible();
  await expect(page.getByText("Alice Tester")).toBeVisible(); // sidebar profile
});

test("wrong password does not sign in", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await page.getByPlaceholder("Email").fill(users.alice.email);
  await page.getByPlaceholder("Password").fill("Wrong-password-1");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();

  // The error is shown in the red message line under the form.
  await expect(page.getByText(/invalid login credentials/i)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Welcome to Crab.ai" })).toBeVisible();
});

test("sign up asks the user to confirm their email", async ({ page }) => {
  // Sends a real confirmation email. On a hosted project that email bounces
  // (fake address) and counts against the email rate limit, so it's opt-in there.
  test.skip(isRemote && process.env.E2E_ALLOW_SIGNUP !== "1", "sends a real email; set E2E_ALLOW_SIGNUP=1 to run on a hosted project");
  await prepare(page);
  await page.goto("/");
  await page.getByRole("button", { name: "New here? Create an account" }).click();
  await page.getByPlaceholder("Email").fill(`signup-${Date.now()}@e2e.test`);
  await page.getByPlaceholder("Password").fill("Signup-Password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Check your email to confirm your account.")).toBeVisible();
});

test("an email confirmation leads to sign-in without signing in", async ({ page }) => {
  await prepare(page);
  // A default-template link: Supabase has confirmed the address before it gets here.
  await page.goto("/auth/confirm?code=unused");
  await expect(page).toHaveURL("/?confirmed");
  await expect(page.getByRole("status")).toHaveText("Email confirmed. Sign in to continue.");
  await expect(page.getByRole("heading", { name: "Welcome to Crab.ai" })).toBeVisible();
  expect((await page.context().cookies()).filter((cookie) => cookie.name.includes("auth-token"))).toEqual([]);
});

test("sign out returns to the landing page", async ({ page }) => {
  await login(page, "otto");
  await chooseFromAccountMenu(page, "Sign out");
  await expect(page.getByRole("heading", { name: "Welcome to Crab.ai" })).toBeVisible();
});

for (const path of [`/f/${ids.alice.lectures}`, `/r/${ids.alice.biology}`, "/settings", "/recording"]) {
  test(`logged-out visit to ${path} shows the landing page at /`, async ({ page }) => {
    await prepare(page);
    await page.goto(path);
    await expect(page).toHaveURL("/");
    await expect(page.getByRole("heading", { name: "Welcome to Crab.ai" })).toBeVisible();
  });
}

test("a signed-in session survives a reload (cookie session, verified on the server)", async ({ page }) => {
  // Not otto: the sign-out test revokes all of otto's sessions (global scope).
  await login(page, "alice");
  await page.reload();
  await expect(accountButton(page)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Welcome to Crab.ai" })).toHaveCount(0);
});

test("invalid email is rejected before reaching Supabase", async ({ page }) => {
  await prepare(page);
  let authCalls = 0;
  page.on("request", (r) => void (r.url().includes("/auth/v1/") && authCalls++));
  await page.goto("/");
  await page.getByPlaceholder("Email").fill("a@b");
  await page.getByPlaceholder("Password").fill("whatever");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("Enter a valid email address.")).toBeVisible();
  expect(authCalls).toBe(0);
});

test("no Content-Security-Policy violations while signing in and out", async ({ page }) => {
  const violations: string[] = [];
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) => {
      (window as unknown as { __csp: string[] }).__csp ??= [];
      (window as unknown as { __csp: string[] }).__csp.push(`${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  page.on("console", (m) => void (/Content.Security.Policy/i.test(m.text()) && violations.push(m.text())));

  const response = await page.goto("/");
  expect(response?.headers()["content-security-policy"]).toContain("'strict-dynamic'");
  await loginViaForm(page, "cleo");
  await page.reload();
  await chooseFromAccountMenu(page, "Sign out");
  await expect(page.getByRole("heading", { name: "Welcome to Crab.ai" })).toBeVisible();

  violations.push(...(await page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? [])));
  expect(violations).toEqual([]);
});
