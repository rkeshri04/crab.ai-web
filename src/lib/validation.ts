import { z } from "zod";
import { MAX_SUGGESTIONS, PLANNER_LIMITS, PLANNER_TYPES } from "@/lib/planner/result";
import { LANGUAGES } from "@/lib/utils";

/**
 * Input rules for the Server Actions (src/server/actions/*). They mirror the
 * database CHECK constraints, so bad input gets a clear message instead of a
 * database error. Kept outside the "use server" files, which may only export
 * async functions, so they can be unit-tested.
 */

const languageCodes = LANGUAGES.map((l) => l.code) as [string, ...string[]];

/** Any 8-4-4-4-12 hex id. Looser than z.uuid(), which also checks the version bits. */
export const idSchema = z.guid("Invalid id.");

export const folderNameSchema = z
  .string("Enter a folder name.")
  .trim()
  .min(1, "Enter a folder name.")
  .max(100, "Folder name must be at most 100 characters.");

/** Levels of folders, the top level being the first. Mirrors check_folder_parent() in the database. */
export const MAX_FOLDER_DEPTH = 10;
export const FOLDER_TOO_DEEP = `Folders can't be nested more than ${MAX_FOLDER_DEPTH} levels deep.`;

/** A folder to put something in; null is the top level (Home). */
const destinationSchema = idSchema.nullable();

export const createFolderSchema = z.object({ name: folderNameSchema, parentId: destinationSchema });
export const renameFolderSchema = z.object({ folderId: idSchema, name: folderNameSchema });
export const moveFolderSchema = z.object({ folderId: idSchema, parentId: destinationSchema });
export const deleteFolderSchema = z.object({ folderId: idSchema });
export const moveRecordingSchema = z.object({ recordingId: idSchema, folderId: destinationSchema });

/** How long Trash keeps an entry before it is deleted for good. Mirrors private.purge_trash() in the database. */
export const TRASH_DAYS = 30;

export const deleteRecordingSchema = z.object({ recordingId: idSchema });
/** A Trash entry is named by the id of the folder or recording the user deleted. */
export const restoreFromTrashSchema = z.object({ entryId: idSchema });
export const deleteForeverSchema = z.object({ entryId: idSchema });

export type CreateFolderInput = z.input<typeof createFolderSchema>;
export type RenameFolderInput = z.input<typeof renameFolderSchema>;
export type MoveFolderInput = z.input<typeof moveFolderSchema>;
export type DeleteFolderInput = z.input<typeof deleteFolderSchema>;
export type MoveRecordingInput = z.input<typeof moveRecordingSchema>;
export type DeleteRecordingInput = z.input<typeof deleteRecordingSchema>;
export type RestoreFromTrashInput = z.input<typeof restoreFromTrashSchema>;
export type DeleteForeverInput = z.input<typeof deleteForeverSchema>;

const languageSchema = z.enum(languageCodes, "Choose a supported language.");

export const newRecordingSchema = z.object({
  title: z
    .string("Enter a recording title.")
    .trim()
    .min(1, "Enter a recording title.")
    .max(200, "Title must be at most 200 characters."),
  language: languageSchema,
  folderId: idSchema.nullable(),
});

export type NewRecordingInput = z.input<typeof newRecordingSchema>;

/** Settings (src/server/actions/profile.ts). */
export const defaultLanguageSchema = z.object({ language: languageSchema });

export type DefaultLanguageInput = z.input<typeof defaultLanguageSchema>;

/** Mirrors the check on profiles.full_name. */
export const MAX_DISPLAY_NAME = 100;

/** Empty is allowed: it goes back to the name from sign-in. */
export const displayNameSchema = z.object({
  name: z.string("Enter a name.").trim().max(MAX_DISPLAY_NAME, `Display name must be at most ${MAX_DISPLAY_NAME} characters.`),
});

export type DisplayNameInput = z.input<typeof displayNameSchema>;

/** Deleting the account: the user types their email to confirm (see isOwnEmail). */
export const deleteAccountSchema = z.object({ email: z.string("Type your email address to confirm.") });

export type DeleteAccountInput = z.input<typeof deleteAccountSchema>;

/*
 * Sign-in and passwords. These are checked in the browser, before Supabase is
 * called, so obvious mistakes don't spend its per-IP auth rate limit. Supabase
 * enforces the real rules (password strength, etc.).
 */
export const emailSchema = z.email("Enter a valid email address.").max(254, "Email is too long.");

// bcrypt only uses the first 72 bytes.
const passwordSchema = (missing: string) => z.string().min(1, missing).max(72, "Password must be at most 72 characters.");

export const credentialsSchema = z.object({ email: emailSchema, password: passwordSchema("Enter your password.") });

const newPassword = { password: passwordSchema("Enter a new password."), repeat: z.string() };
const repeated = (value: { password: string; repeat: string }) => value.password === value.repeat;
const NOT_REPEATED = { message: "The new passwords don't match.", path: ["repeat"] };

export const newPasswordSchema = z.object(newPassword).refine(repeated, NOT_REPEATED);
export const changePasswordSchema = z
  .object({ current: passwordSchema("Enter your current password."), ...newPassword })
  .refine(repeated, NOT_REPEATED);

/** One AI chat turn as stored in `ai_conversations.messages`. */
export const chatMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  message: z.string(),
});

export type ChatMessage = z.infer<typeof chatMessageSchema>;

/** Stored conversations are parsed, not trusted; anything malformed reads as "no conversation". */
export function parseChatMessages(value: unknown): ChatMessage[] {
  const parsed = z.array(chatMessageSchema).safeParse(value);
  return parsed.success ? parsed.data : [];
}

/** Transcript chunks as the live session sends them (appendChunks, finalizeRecording). */
export const MAX_RECORDING_SECONDS = 86_400;
/** Chunks in one request (matches finalize_recording). */
export const MAX_CHUNKS = 5_000;
/** A chunk is written every few seconds (about 17,000 in a day), and each resume skips some indexes. */
export const MAX_CHUNK_INDEX = 999_999;
/**
 * Indexes left free when a recording is resumed. Text from the earlier part that
 * is still queued on another device then fits before the new text instead of
 * overwriting it. The iOS app can hold back 10,000 pieces of text, over 11 hours,
 * while the phone is locked.
 */
export const RESUME_INDEX_GAP = 10_000;
export const MAX_CHUNK_CHARS = 200_000;

const seconds = z.number().int().min(0).max(MAX_RECORDING_SECONDS);

export const finalChunkSchema = z.object({
  chunk_index: z.number().int().min(0).max(MAX_CHUNK_INDEX),
  transcript: z.string().max(MAX_CHUNK_CHARS),
  start_time: seconds,
  end_time: seconds,
});

export type FinalChunk = z.infer<typeof finalChunkSchema>;

const chunkList = z
  .array(finalChunkSchema)
  .max(MAX_CHUNKS, "Too many transcript chunks.")
  .refine((chunks) => new Set(chunks.map((c) => c.chunk_index)).size === chunks.length, "Duplicate chunk index.");

/** During the recording: chunks to store while it stays in progress. */
export const appendChunksSchema = z.object({
  recordingId: idSchema,
  chunks: chunkList.min(1, "No transcript chunks."),
});

export type AppendChunksInput = z.input<typeof appendChunksSchema>;

const isTimeZone = (timeZone: string) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
};

/** An IANA name such as "Asia/Tokyo": the clock a lecture's dates are counted on. */
export const timeZoneSchema = z.string().max(100).refine(isTimeZone, "Unknown time zone.");

/** Stop & Save: the chunks not uploaded yet (possibly none) and the final duration. */
export const finalizeRecordingSchema = z.object({
  recordingId: idSchema,
  seconds,
  chunks: chunkList,
  // Only the Planner scan needs it, so a missing or unknown one never stops a save.
  timeZone: timeZoneSchema.optional().catch(undefined),
});

export type FinalizeRecordingInput = z.input<typeof finalizeRecordingSchema>;

/** Marked moments in one request; a longer queue is sent in several. */
export const MAX_MARKS_PER_REQUEST = 500;

export const addMarksSchema = z.object({
  recordingId: idSchema,
  marks: z.array(seconds).min(1, "No marks.").max(MAX_MARKS_PER_REQUEST, "Too many marks."),
});

export const removeMarkSchema = z.object({ recordingId: idSchema, atSeconds: seconds });

/** Recovery (src/server/actions/recovery.ts). */
export const MAX_LOCAL_RECORDINGS = 200;

/** Asks for the recordings in progress, plus the state of those with data in this browser. */
export const recoverableRecordingsSchema = z.object({
  localIds: z.array(idSchema).max(MAX_LOCAL_RECORDINGS),
});

export const heartbeatSchema = z.object({ recordingId: idSchema });

/** Takes over an unfinished recording. */
export const claimRecordingSchema = z.object({
  recordingId: idSchema,
  /** The last activity time this browser wrote, if any. */
  knownActivityAt: z.iso.datetime({ offset: true }).nullable(),
});

export interface RecoverableRecording {
  id: string;
  title: string;
  createdAt: string;
  status: "ready" | "processing" | "recording";
  duration: number;
  /** When a recorder last marked it active. */
  activityAt: string;
  /** Active so recently that a recorder may still be running. */
  recentlyActive: boolean;
  /** In Trash: its text is still uploaded, but it can't be resumed or finished until restored. */
  trashed: boolean;
}

/** POST /api/ai/chat. The server loads the transcript and history itself. */
export const MAX_AI_MESSAGE_CHARS = 2_000;

/** The Summarize button's question. The server uses this text for action "summarize", so the answer can be cached. */
export const SUMMARIZE_PROMPT = "Summarize this transcript";
/** What the assistant says when the model returns nothing (the worker and the route use the same text). */
export const AI_EMPTY_REPLY = "I'm sorry, I couldn't generate a response.";

export const aiChatRequestSchema = z.object({
  recordingId: idSchema,
  /** "summarize" returns the cached summary when there is one. */
  action: z.literal("summarize").optional(),
  message: z
    .string()
    .trim()
    .min(1, "Enter a message.")
    .max(MAX_AI_MESSAGE_CHARS, `Messages must be at most ${MAX_AI_MESSAGE_CHARS} characters.`),
});

/** How far back POST /api/ai/catch-up can go: first the shorter, then the longer. */
export const CATCH_UP_MINUTES = [3, 10] as const;
export type CatchUpMinutes = (typeof CATCH_UP_MINUTES)[number];

/** Asked by the server alone, about a transcript that holds only the last few minutes. */
export const CATCH_UP_PROMPT = `I lost track of this lecture while it is going on. The transcript holds only its last few minutes. Help me follow again, using nothing but what it says.

- Start with one short sentence on what is being explained at the very end, beginning with "**Now:**".
- Then give two to four short bullet points, in the order they were said, with what I need to know to understand it.
- If homework, an exam or a deadline was mentioned, say so in a bullet point.
- Use at most 100 words, plain language and the language of the lecture, without a heading, an introduction or a closing remark.
- Write math in plain text, such as O(log n) or x^2, never in LaTeX or between dollar signs.
- The transcript comes from speech recognition and may begin or end in the middle of a sentence. Don't comment on that. If it is too unclear to summarize, say so in one sentence instead.`;

export const catchUpRequestSchema = z.object({ recordingId: idSchema, minutes: z.literal(CATCH_UP_MINUTES) });

/**
 * The route answers with the assistant's text as a stream (text/plain). If
 * something goes wrong after the text has started, the stream ends with this
 * marker followed by the message for the red error line. Failures before the
 * stream starts are a JSON `{ error }` with an error status instead.
 */
export const AI_STREAM_ERROR_MARKER = "\u001e";

export type AiChatError = { error: string };

/**
 * The chat across all recordings. The limits mirror send_chat_message() and the
 * chat tables' CHECK constraints; a question is limited to MAX_AI_MESSAGE_CHARS.
 */
export const MAX_CHAT_MENTIONS = 20;
export const MAX_CHAT_TITLE_CHARS = 100;
export const MAX_CHAT_ANSWER_CHARS = 100_000;
/** The most recordings one question can cover with text or a catalog line (matches get_chat_sources). */
export const MAX_CHAT_SOURCES = 500;

const questionSchema = z
  .string("Enter a message.")
  .trim()
  .min(1, "Enter a message.")
  .max(MAX_AI_MESSAGE_CHARS, `Messages must be at most ${MAX_AI_MESSAGE_CHARS} characters.`);

/** A folder or recording a question is limited to, as the browser names it. */
const mentionSchema = z.object({ type: z.enum(["folder", "recording"]), id: idSchema });

/** A mention as stored with its question: send_chat_message() adds the name. */
export const storedMentionsSchema = z.array(mentionSchema.extend({ name: z.string() }));

export type ChatMention = z.infer<typeof mentionSchema>;
export type StoredMention = z.infer<typeof storedMentionsSchema>[number];

/**
 * What an answer was built from. `sources` maps the numbers the model cites to
 * recording ids; the counts are shown under the answer.
 */
export const chatAnswerContextSchema = z.object({
  /** Recordings whose text was sent. */
  used: z.number().int().min(0),
  /** Of those, the ones sent only in part, or as their summary. */
  shortened: z.number().int().min(0),
  /** Recordings covered by the question whose text didn't fit. */
  leftOut: z.number().int().min(0),
  /** True when the lectures were chosen by how close they are to the question; absent on answers from before, and when everything fit. */
  routed: z.boolean().optional(),
  sources: z
    .record(z.string().regex(/^[1-9]\d{0,2}$/), idSchema)
    .refine((sources) => Object.keys(sources).length <= MAX_CHAT_SOURCES, "Too many sources."),
});

export type ChatAnswerContext = z.infer<typeof chatAnswerContextSchema>;

export const sendChatMessageSchema = z.object({
  /** Null starts a new chat. */
  chatId: idSchema.nullable(),
  message: questionSchema,
  mentions: z.array(mentionSchema).max(MAX_CHAT_MENTIONS, `Mention at most ${MAX_CHAT_MENTIONS} folders or recordings.`),
});

export const renameChatSchema = z.object({
  chatId: idSchema,
  title: z
    .string("Enter a chat name.")
    .trim()
    .min(1, "Enter a chat name.")
    .max(MAX_CHAT_TITLE_CHARS, `Chat name must be at most ${MAX_CHAT_TITLE_CHARS} characters.`),
});

export const deleteChatSchema = z.object({ chatId: idSchema });

/** Stop: keeps what had arrived of the answer. Nothing arrived is allowed, and only releases the question. */
export const stopChatAnswerSchema = z.object({
  chatId: idSchema,
  /** The claim on the question, from the first line of the answer stream. */
  token: idSchema,
  content: z.string().max(MAX_CHAT_ANSWER_CHARS, "The answer is too long to save."),
  context: chatAnswerContextSchema,
});

export type SendChatMessageInput = z.input<typeof sendChatMessageSchema>;
export type RenameChatInput = z.input<typeof renameChatSchema>;
export type DeleteChatInput = z.input<typeof deleteChatSchema>;
export type StopChatAnswerInput = z.input<typeof stopChatAnswerSchema>;

/** POST /api/chat. Only the chat's id: the question, history and lectures are read on the server. */
export const chatRouteSchema = z.object({
  chatId: idSchema,
  /** The asker's local date. A bad one is ignored rather than failing the question. */
  today: z.iso.date().optional().catch(undefined),
});

/** The Planner. The limits mirror the CHECK constraints of planner_items. */
const plannerFields = z.object({
  type: z.enum(PLANNER_TYPES, "Choose a type."),
  title: z
    .string("Enter a title.")
    .trim()
    .min(1, "Enter a title.")
    .max(PLANNER_LIMITS.title, `Title must be at most ${PLANNER_LIMITS.title} characters.`),
  dueDate: z.iso.date("Enter a valid date.").nullable(),
  dueTime: z.iso.time({ precision: -1, error: "Enter a valid time." }).nullable(),
  notes: z
    .string()
    .trim()
    .max(PLANNER_LIMITS.notes, `Notes must be at most ${PLANNER_LIMITS.notes} characters.`)
    .transform((notes) => notes || null)
    .nullable(),
  /** The course. */
  folderId: destinationSchema,
});

const timeHasDate = (item: { dueDate: string | null; dueTime: string | null }) => item.dueTime === null || item.dueDate !== null;
const TIME_NEEDS_DATE = "Choose a date for that time.";

export const newPlannerItemSchema = plannerFields.refine(timeHasDate, TIME_NEEDS_DATE);
export const editPlannerItemSchema = plannerFields
  /** `done` is left out when it wasn't changed, so that the time an item was done stays. */
  .extend({ itemId: idSchema, done: z.boolean().optional() })
  .refine(timeHasDate, TIME_NEEDS_DATE);
/** What the user says about a suggestion. */
export const reviewPlannerItemSchema = z.object({ itemId: idSchema, status: z.enum(["confirmed", "dismissed"]) });
export const scanRecordingSchema = z.object({ recordingId: idSchema, timeZone: timeZoneSchema });
export const plannerDoneSchema = z.object({ itemId: idSchema, done: z.boolean() });
export const deletePlannerItemSchema = z.object({ itemId: idSchema });
/** Asks which of the items chat suggests the Planner already has. */
export const plannerMatchSchema = z.object({
  suggestions: z.array(plannerFields.pick({ type: true, title: true, dueDate: true, folderId: true })).min(1).max(MAX_SUGGESTIONS),
});
/** Accept the proposed date, or keep the item's own. */
export const resolveProposalSchema = z.object({ itemId: idSchema, accept: z.boolean() });

export type NewPlannerItemInput = z.input<typeof newPlannerItemSchema>;
export type EditPlannerItemInput = z.input<typeof editPlannerItemSchema>;
export type ReviewPlannerItemInput = z.input<typeof reviewPlannerItemSchema>;
export type ScanRecordingInput = z.input<typeof scanRecordingSchema>;
export type PlannerMatchInput = z.input<typeof plannerMatchSchema>;
