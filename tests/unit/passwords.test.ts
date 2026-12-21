import { AuthApiError, AuthRetryableFetchError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { UNREACHABLE } from "@/hooks/use-submit";
import {
  describePasswordChanged,
  GOOGLE_ONLY,
  hasPassword,
  passwordReset,
  publicResetError,
  replacePassword,
  setPassword,
} from "@/lib/passwords";
import { changePasswordSchema, newPasswordSchema } from "@/lib/validation";

const signInWithPassword = vi.fn();
const updateUser = vi.fn();
const signOut = vi.fn();
const auth = { signInWithPassword, updateUser, signOut } as unknown as Parameters<typeof setPassword>[0];
const input = { email: "a@example.com", current: "Old-password-1", password: "New-password-1", captchaToken: "token" };

beforeEach(() => {
  signInWithPassword.mockReset().mockResolvedValue({ error: null });
  updateUser.mockReset().mockResolvedValue({ error: null });
  signOut.mockReset().mockResolvedValue({ error: null });
});

describe("replacePassword", () => {
  it("proves the current password, sets the new one, then ends the other sessions", async () => {
    await expect(replacePassword(auth, input)).resolves.toEqual({ otherDevicesSignedOut: true });
    expect(signInWithPassword).toHaveBeenCalledWith({ email: input.email, password: input.current, options: { captchaToken: "token" } });
    expect(updateUser).toHaveBeenCalledWith({ password: input.password });
    expect(signOut).toHaveBeenCalledWith({ scope: "others" });
    expect(signInWithPassword.mock.invocationCallOrder[0]).toBeLessThan(updateUser.mock.invocationCallOrder[0]);
    expect(updateUser.mock.invocationCallOrder[0]).toBeLessThan(signOut.mock.invocationCallOrder[0]);
  });

  it("changes nothing when the current password is wrong", async () => {
    signInWithPassword.mockResolvedValue({ error: new AuthApiError("Invalid login credentials", 400, "invalid_credentials") });
    await expect(replacePassword(auth, input)).rejects.toThrow("Your current password is wrong.");
    expect(updateUser).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
  });

  it("passes on any other reason the current password couldn't be checked", async () => {
    signInWithPassword.mockResolvedValue({ error: new AuthApiError("Request rate limit reached", 429, "over_request_rate_limit") });
    await expect(replacePassword(auth, input)).rejects.toThrow("Request rate limit reached");
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("shows Supabase's own words for a password it refuses, and keeps the other sessions", async () => {
    updateUser.mockResolvedValue({ error: new AuthApiError("Password should be at least 8 characters.", 422, "weak_password") });
    await expect(replacePassword(auth, input)).rejects.toThrow("Password should be at least 8 characters.");
    expect(signOut).not.toHaveBeenCalled();
  });

  it("says the password changed when only ending the other sessions failed", async () => {
    signOut.mockResolvedValue({ error: new AuthRetryableFetchError("Failed to fetch", 0) });
    const result = await replacePassword(auth, input);
    expect(result).toEqual({ otherDevicesSignedOut: false });
    expect(describePasswordChanged(result)).toBe("Password changed, but your other devices couldn't be signed out.");
  });
});

describe("passwordReset", () => {
  const verifyOtp = vi.fn();
  const detached = { verifyOtp, updateUser, signOut } as unknown as Parameters<typeof passwordReset>[0];
  const account = (providers: string[]) => ({ data: { user: { id: "user-1", app_metadata: { providers } } }, error: null });

  beforeEach(() => {
    verifyOtp.mockReset().mockResolvedValue(account(["email"]));
  });

  it("spends the token only on submit, then ends every session", async () => {
    const reset = passwordReset(detached, "abc");
    expect(verifyOtp).not.toHaveBeenCalled();
    await expect(reset("New-password-1")).resolves.toEqual({ userId: "user-1", otherDevicesSignedOut: true });
    expect(verifyOtp).toHaveBeenCalledWith({ type: "recovery", token_hash: "abc" });
    expect(updateUser).toHaveBeenCalledWith({ password: "New-password-1" });
    expect(signOut).toHaveBeenCalledWith({ scope: "global" });
  });

  it("retries a refused password without spending the token again", async () => {
    updateUser.mockResolvedValueOnce({ error: new AuthApiError("Too weak.", 422, "weak_password") });
    const reset = passwordReset(detached, "abc");
    await expect(reset("a")).rejects.toThrow("Too weak.");
    await expect(reset("New-password-1")).resolves.toMatchObject({ userId: "user-1" });
    expect(verifyOtp).toHaveBeenCalledTimes(1);
  });

  it("gives a Google account no password, however often it is asked", async () => {
    verifyOtp.mockResolvedValue(account(["google"]));
    const reset = passwordReset(detached, "abc");
    await expect(reset("New-password-1")).rejects.toThrow(GOOGLE_ONLY);
    await expect(reset("New-password-1")).rejects.toThrow(GOOGLE_ONLY);
    expect(updateUser).not.toHaveBeenCalled();
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("says when the link is spent, and changes nothing", async () => {
    verifyOtp.mockResolvedValue({ data: { user: null }, error: new AuthApiError("Token has expired or is invalid", 403, "otp_expired") });
    await expect(passwordReset(detached, "abc")("New-password-1")).rejects.toThrow("This link has expired or was already used.");
    expect(updateUser).not.toHaveBeenCalled();
  });
});

describe("the new password fields", () => {
  const message = (schema: typeof newPasswordSchema | typeof changePasswordSchema, value: object) =>
    schema.safeParse(value).error?.issues[0]?.message;

  it("refuses two that differ", () => {
    expect(message(newPasswordSchema, { password: "New-password-1", repeat: "New-password-2" })).toBe("The new passwords don't match.");
    expect(message(changePasswordSchema, { current: "x", password: "New-password-1", repeat: "" })).toBe("The new passwords don't match.");
  });

  it("needs each to be filled in, and no longer than bcrypt reads", () => {
    expect(message(changePasswordSchema, { current: "", password: "a", repeat: "a" })).toBe("Enter your current password.");
    expect(message(newPasswordSchema, { password: "", repeat: "" })).toBe("Enter a new password.");
    const long = "a".repeat(73);
    expect(message(newPasswordSchema, { password: long, repeat: long })).toBe("Password must be at most 72 characters.");
  });

  it("leaves strength to Supabase, and keeps spaces", () => {
    expect(newPasswordSchema.parse({ password: " a ", repeat: " a " }).password).toBe(" a ");
  });
});

describe("hasPassword", () => {
  it("is false only for an account that signs in with Google alone", () => {
    expect(hasPassword({ provider: "google", providers: ["google"] })).toBe(false);
    expect(hasPassword({ provider: "google" })).toBe(false);
    expect(hasPassword({ provider: "email", providers: ["email"] })).toBe(true);
    expect(hasPassword({ provider: "google", providers: ["google", "email"] })).toBe(true);
    expect(hasPassword({})).toBe(true);
    expect(hasPassword(undefined)).toBe(true);
  });
});

describe("publicResetError", () => {
  it("hides what only happens to an address with an account", () => {
    expect(publicResetError(new AuthApiError("Wait 40 seconds.", 429, "over_email_send_rate_limit"))).toBeNull();
    expect(publicResetError(new AuthApiError("Error sending recovery email", 500, "unexpected_failure"))).toBeNull();
    expect(publicResetError(new AuthApiError("Email address not authorized", 400, "email_address_not_authorized"))).toBeNull();
  });

  it("shows what happens to every address alike", () => {
    expect(publicResetError(new AuthApiError("captcha protection: request disallowed", 400, "captcha_failed"))).toBe(
      "captcha protection: request disallowed",
    );
    expect(publicResetError(new AuthApiError("Request rate limit reached", 429, "over_request_rate_limit"))).toBe("Request rate limit reached");
    expect(publicResetError(new AuthRetryableFetchError("Failed to fetch", 0))).toBe(UNREACHABLE);
    expect(publicResetError(new Error("Enter a valid email address."))).toBe("Enter a valid email address.");
  });
});
