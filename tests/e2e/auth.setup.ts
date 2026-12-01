import { test as setup } from "@playwright/test";
import { loginViaForm, sessionFile } from "./support/app";
import { users, type UserKey } from "./support/data";

/**
 * Signs every fixture user in once per run and saves the session, so the specs
 * don't log in again for every test (hosted Supabase rate-limits sign-ins per IP).
 */
for (const user of Object.keys(users) as UserKey[]) {
  setup(`sign in ${user}`, async ({ page }) => {
    await loginViaForm(page, user);
    await page.context().storageState({ path: sessionFile(user) });
  });
}
