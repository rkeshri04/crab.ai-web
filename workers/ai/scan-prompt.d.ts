export interface UpcomingItem {
  type: string;
  title: string;
  course: string;
  date: string | null;
}

export const SCAN_MODEL_OPTIONS: Readonly<Record<string, unknown>>;
export const MAX_UPCOMING: number;
export function scanMessages(request: {
  text: string;
  lectureDate: string;
  upcoming?: readonly UpcomingItem[];
}): { role: "system" | "user"; content: string }[];
