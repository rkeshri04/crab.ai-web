/**
 * The address a link written by the model may point to, in the form the browser
 * will open (so a look-alike domain shows as such), or null to show no link.
 * Only https: nothing that runs, and nothing relative to the app.
 */
export function safeLink(href: string | undefined) {
  if (!href) return null;
  try {
    const url = new URL(href);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}
