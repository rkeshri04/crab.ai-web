import { z } from "zod";
import { getLanguageLabel } from "@/lib/utils";

/**
 * Shape of the `get_dashboard_data()` RPC and the transform the UI applies to
 * it. The RPC returns untyped JSON, so it is parsed here instead of cast.
 */
const folderSchema = z.object({
  id: z.string(),
  name: z.string(),
  parent_id: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

export const recordingStatusSchema = z.enum(["ready", "processing", "recording"]);
export type RecordingStatus = z.infer<typeof recordingStatusSchema>;

const dashboardRecordingSchema = z.object({
  id: z.string(),
  title: z.string(),
  created_at: z.string(),
  duration: z.number(),
  status: recordingStatusSchema,
  language: z.string(),
  folder_id: z.string().nullable(),
  preview: z.string(),
});

export const dashboardDataSchema = z.object({
  folders: z.array(folderSchema),
  recordings: z.array(dashboardRecordingSchema),
});

export type Folder = z.infer<typeof folderSchema>;
export type DashboardRecording = z.infer<typeof dashboardRecordingSchema>;
export type DashboardData = z.infer<typeof dashboardDataSchema>;

/** A recording as the dashboard, sidebar and detail screens display it. */
export interface RecordingData {
  id: string;
  title: string;
  preview: string;
  date: string;
  time: string;
  duration: string;
  /** The length that `duration` shows. */
  seconds: number;
  status: RecordingStatus;
  language: string;
  transcript: string;
  folder_id?: string | null;
}

export const NO_TRANSCRIPT = "No transcript available yet...";

/** 754 → "12:34". */
export function formatDuration(totalSeconds: number) {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

/** 2152 → "36 min": with units, as "35:52" next to a date reads as a time of day. */
export function formatShortDuration(totalSeconds: number) {
  if (totalSeconds < 60) return `${totalSeconds} sec`;
  const totalMinutes = Math.round(totalSeconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes} min`;
  return minutes === 0 ? `${hours} hr` : `${hours} hr ${minutes} min`;
}

/** The language's name on cards and the recording page; an unsupported code shows as it is. */
export const languageBadge = (code: string) => getLanguageLabel(code);

/**
 * Date and time in the viewer's time zone, e.g. "01/12/2026" and "02:30:00 PM".
 * Pass `local = false` while rendering on the server or hydrating (see
 * useIsClient): the strings are then empty until the browser fills them in.
 */
export function formatRecordingDate(iso: string, local: boolean) {
  if (!local) return { date: "", time: "" };
  const createdAt = new Date(iso);
  return {
    date: createdAt.toLocaleDateString("en-US", { month: "2-digit", day: "2-digit", year: "numeric" }),
    time: createdAt.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
  };
}

export function toRecordingItem(rec: DashboardRecording, localDates: boolean): RecordingData {
  const preview = rec.preview.slice(0, 120) + (rec.preview.length > 120 ? "..." : "");
  return {
    id: rec.id,
    title: rec.title,
    preview,
    ...formatRecordingDate(rec.created_at, localDates),
    duration: formatDuration(rec.duration || 0),
    seconds: rec.duration || 0,
    status: rec.status,
    language: languageBadge(rec.language),
    transcript: rec.preview,
    folder_id: rec.folder_id ?? null,
  };
}

/** The signed-in user's display name and avatar. */
export interface UserProfileData {
  displayName: string;
  id?: string;
  profilePic?: string;
}

/** What the user has chosen in settings, kept in their `profiles` row. */
export interface ProfileSettings {
  /** The name to show; empty means the one from sign-in. */
  fullName: string;
  /** The language preselected for a new recording. */
  defaultLanguage: string;
}

/**
 * `fullName` is the one in the account, which wins. Without it: the name from
 * sign-in, or the start of the email. Sign-in metadata alone can't hold a chosen
 * name, as Google overwrites it at the next sign-in.
 */
export function profileFromUser(
  user: { id: string; email?: string; user_metadata?: Record<string, unknown> },
  fullName = "",
): UserProfileData {
  const metadata = user.user_metadata ?? {};
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
  const email = user.email ?? "";
  const displayName = str(fullName) || str(metadata.full_name) || str(metadata.name) || (email ? email.split("@")[0] : "User");
  return { displayName, id: user.id, profilePic: str(metadata.picture) };
}
