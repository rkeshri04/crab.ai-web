/** Switches for parts of the app, read on the server, from the environment. */

/** Whether settings shows the plan section: `enable_plan=TRUE`. */
export const isPlanEnabled = (value: string | undefined) => value?.trim().toLowerCase() === "true";

/**
 * Turns off choosing lectures by the question, and the indexing it needs, so the
 * chat sends the newest lectures and nothing is embedded: `disable_lecture_routing=TRUE`.
 */
export const isLectureRoutingDisabled = (value: string | undefined) => value?.trim().toLowerCase() === "true";
