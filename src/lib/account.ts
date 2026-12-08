/**
 * Whether what was typed to confirm deleting the account is its email address.
 * Capitals and surrounding spaces don't matter: phones add both.
 */
export function isOwnEmail(typed: string, email: string | undefined): boolean {
  return !!email && typed.trim().toLowerCase() === email.toLowerCase();
}
