/** Removes anything that looks like a delimiter, so no text can pose as the end of the material around it. */
export const withoutDelimiters = (text) => text.replace(/<{3,}|>{3,}/g, " ");
/** A title or folder path, kept to its own line. */
export const label = (text) => withoutDelimiters(text).replace(/\s+/g, " ");
