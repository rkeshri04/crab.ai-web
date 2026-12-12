export const CARD_MODEL_OPTIONS: Readonly<Record<string, unknown>>;
export const MAX_CARD_CHARS: number;
export function cardMessages(request: { text: string }): { role: "system" | "user"; content: string }[];
export function cleanCard(answer: unknown): string;
