import { expect, test, type Page } from "@playwright/test";
import { loginViaForm, prepare, signedInMarker } from "./support/app";
import { PASSWORD, users } from "./support/data";
import { resolveSupabase } from "./support/env";
import { adminClient } from "./support/recording";

/*
 * No email is ever sent: reset requests are answered here, in the browser, and
 * the link itself is made with the admin key. Every test signs in through the
 * form, as changing a password ends the user's other sessions.
 */
test.describe.configure({ mode: "serial" });

const NEW_PASSWORD = "E2e-Changed-456";
const email = users.paul.email;

/** Paul's account, with the id taken from a link that is thrown away. */
async function paul() {
  const { data, error } = await adminClient().auth.admin.generateLink({ type: "recovery", email });
  if (error) throw error;
  return { id: data.user.id, tokenHash: data.properties.hashed_token };
}

async function restore(providers: string[]) {
  const { id } = await paul();
  const { error } = await adminClient().auth.admin.updateUserById(id, {
    password: PASSWORD,
    app_metadata: { provider: providers[0], providers },
  });
  if (error) throw error;
}

test.beforeEach(() => restore(["email"]));
test.afterAll(() => restore(["email"]));

/** Whether Supabase still renews the session this page's cookies hold. */
async function canRefresh(page: Page) {
  const chunks = (await page.context().cookies())
    .filter((cookie) => /-auth-token(\.\d+)?$/.test(cookie.name))
    .sort((a, b) => a.name.localeCompare(b.name));
  const value = chunks.map((cookie) => cookie.value).join("");
  const session = JSON.parse(Buffer.from(value.replace(/^base64-/, ""), "base64url").toString()) as { refresh_token: string };
  const { url, publishableKey } = resolveSupabase();
  const response = await fetch(`${url}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST",
    headers: { apikey: publishableKey, "content-type": "application/json" },
    body: JSON.stringify({ refresh_token: session.refresh_token }),
  });
  return response.ok;
}

const passwordRow = (page: Page) => page.getByRole("group", { name: "Password" });

async function signIn(page: Page, password: string) {
  await page.goto("/");
  await page.getByPlaceholder("Email").fill(email);
  await page.getByPlaceholder("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

/** Answers reset requests as Supabase would, and records what was asked for. */
async function interceptReset(page: Page, status = 200, body: object = {}) {
  const asked: { email: string; url: string }[] = [];
  await page.route("**/auth/v1/recover**", (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    asked.push({ email: route.request().postDataJSON().email, url: route.request().url() });
    return route.fulfill({ status, json: body, headers: { "access-control-allow-origin": "*" } });
  });
  return asked;
}

test("changing the password asks for the current one and signs out other devices", async ({ page, browser }) => {
  const elsewhere = await browser.newPage();
  await loginViaForm(elsewhere, "paul");
  await loginViaForm(page, "paul");
  await page.goto("/settings");

  const open = passwordRow(page).getByRole("button", { name: "Change password" });
  await open.click();
  const dialog = page.getByRole("dialog", { name: "Change password" });
  const current = dialog.getByLabel("Current password");
  const next = dialog.getByLabel("New password", { exact: true });
  const repeat = dialog.getByLabel("Repeat new password");
  const submit = dialog.getByRole("button", { name: "Change password" });
  const fill = async (a: string, b: string, c: string) => {
    await current.fill(a);
    await next.fill(b);
    await repeat.fill(c);
    await submit.click();
  };

  await fill(PASSWORD, NEW_PASSWORD, `${NEW_PASSWORD}x`);
  await expect(dialog.getByRole("alert")).toHaveText("The new passwords don't match.");
  await fill("Wrong-password-1", NEW_PASSWORD, NEW_PASSWORD);
  await expect(dialog.getByRole("alert")).toHaveText("Your current password is wrong.");
  // Too weak for any project: Supabase's own words are shown.
  await fill(PASSWORD, "abc", "abc");
  await expect(dialog.getByRole("alert")).toContainText(/password/i);

  await fill(PASSWORD, NEW_PASSWORD, NEW_PASSWORD);
  await expect(dialog).toHaveCount(0);
  await expect(passwordRow(page).getByRole("status")).toHaveText("Password changed. Your other devices are signed out.");
  await expect(open).toBeFocused();
  // This device stays signed in, and the other one doesn't.
  await page.reload();
  await expect(passwordRow(page)).toBeVisible();
  // An access token lives on for a while, so ask what matters: can that device get another?
  expect(await canRefresh(elsewhere)).toBe(false);
  expect(await canRefresh(page)).toBe(true);
  await elsewhere.close();

  await page.context().clearCookies();
  await signIn(page, PASSWORD);
  await expect(page.getByText(/invalid login credentials/i)).toBeVisible();
  await signIn(page, NEW_PASSWORD);
  await expect(signedInMarker(page, "paul")).toBeVisible();
});

const signedOut = (page: Page) => expect(page.getByRole("heading", { name: "Welcome to Crab.ai" })).toBeVisible();
const sessionCookies = async (page: Page) => (await page.context().cookies()).filter((cookie) => cookie.name.includes("auth-token"));

/** The link as the reset email writes it. */
const resetLink = async () => `/auth/confirm?token_hash=${(await paul()).tokenHash}&type=recovery`;

async function submitNewPassword(page: Page, password: string, repeat = password) {
  await page.getByLabel("New password", { exact: true }).fill(password);
  await page.getByLabel("Repeat new password").fill(repeat);
  await page.keyboard.press("Enter");
}

test("a reset link sets a new password once, and never signs in", async ({ page }) => {
  const link = await resetLink();
  await prepare(page);
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "Set a new password" })).toBeVisible();
  // Opening the link is not signing in.
  expect(await sessionCookies(page)).toEqual([]);
  await page.goto("/");
  await signedOut(page);

  // The link was only opened, so it still works.
  await page.goto(link);
  await submitNewPassword(page, NEW_PASSWORD, "something else");
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("The new passwords don't match.");
  await submitNewPassword(page, "abc");
  await expect(page.getByRole("main").getByRole("alert")).toContainText(/password/i);
  await submitNewPassword(page, NEW_PASSWORD);
  await expect(page.getByRole("status")).toHaveText("Password changed. Sign in with your new password.");
  expect(await sessionCookies(page)).toEqual([]);
  await page.getByRole("link", { name: "Go to sign in" }).click();
  await signedOut(page);

  await page.goto(link);
  await submitNewPassword(page, "E2e-Another-789");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("This link has expired or was already used.");
  await signIn(page, NEW_PASSWORD);
  await expect(signedInMarker(page, "paul")).toBeVisible();
});

test("a reset by someone signed in signs this browser out too", async ({ page }) => {
  await loginViaForm(page, "paul");
  await page.goto(await resetLink());
  await submitNewPassword(page, NEW_PASSWORD);
  await page.getByRole("link", { name: "Go to sign in" }).click();
  await signedOut(page);
});

test("a reset link gives a Google account neither a sign-in nor a password", async ({ page }) => {
  // A test can't make a real Google identity, and verifying a link rebuilds the
  // providers from the identities, so Supabase's answer is rewritten here.
  await page.route("**/auth/v1/verify**", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    const response = await route.fetch();
    const session = await response.json();
    session.user.app_metadata = { provider: "google", providers: ["google"] };
    return route.fulfill({ response, json: session });
  });
  await prepare(page);
  await page.goto(await resetLink());
  await submitNewPassword(page, NEW_PASSWORD);
  await expect(page.getByRole("main").getByRole("alert")).toContainText("This account signs in with Google");
  expect(await sessionCookies(page)).toEqual([]);
  await page.goto("/");
  await signedOut(page);
  // The password is as it was.
  await signIn(page, PASSWORD);
  await expect(signedInMarker(page, "paul")).toBeVisible();
});

test("/reset-password without a token says the link didn't work, signed in or not", async ({ page }) => {
  await prepare(page);
  await page.goto("/reset-password");
  await expect(page).toHaveURL("/auth/link-error");
  await loginViaForm(page, "paul");
  await page.goto("/reset-password");
  await expect(page).toHaveURL("/auth/link-error");
});

test("forgot password on the sign-in form never says whether an account exists, by keyboard on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await prepare(page);
  // The refusal only a real account gets.
  const asked = await interceptReset(page, 429, { code: "over_email_send_rate_limit", msg: "For security purposes, wait 40 seconds." });
  await page.goto("/");
  await page.getByRole("button", { name: "Forgot password?" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByPlaceholder("Email")).toBeFocused();
  await expect(page.getByPlaceholder("Password")).toHaveCount(0);
  await page.keyboard.type("someone@e2e.test");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toHaveText("If an account exists for that address, we've sent it a link to set a new password.");
  expect(asked).toHaveLength(1);
  expect(asked[0].email).toBe("someone@e2e.test");
  expect(decodeURIComponent(asked[0].url)).toContain("/auth/confirm");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  await page.getByRole("button", { name: "Back to sign in" }).click();
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
});

test("forgot password in settings emails the signed-in address", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loginViaForm(page, "paul");
  const asked = await interceptReset(page);
  await page.goto("/settings");
  const forgot = passwordRow(page).getByRole("button", { name: "Forgot password?" });
  await forgot.click();
  await expect(passwordRow(page).getByRole("status")).toHaveText(`We've sent a link to set a new password to ${email}.`);
  expect(asked.map((request) => request.email)).toEqual([email]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("an account that signs in with Google has no password buttons", async ({ page }) => {
  // The password still works for the test; only what the account says about itself changes.
  await restore(["google"]);
  await loginViaForm(page, "paul");
  await page.goto("/settings");
  await expect(passwordRow(page)).toContainText("You sign in with Google");
  await expect(passwordRow(page).getByRole("button")).toHaveCount(0);
});
