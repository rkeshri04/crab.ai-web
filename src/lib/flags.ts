/** Switches for parts of the app that are not ready. Read on the server, from the environment. */

/** Whether settings shows the plan section: `enable_plan=TRUE`. */
export const isPlanEnabled = (value: string | undefined) => value?.trim().toLowerCase() === "true";
