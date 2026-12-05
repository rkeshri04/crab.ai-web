import { z } from "zod";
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

export const newRecordingSchema = z.object({
  title: z
    .string("Enter a recording title.")
    .trim()
    .min(1, "Enter a recording title.")
    .max(200, "Title must be at most 200 characters."),
  language: z.enum(languageCodes, "Choose a supported language."),
  folderId: idSchema.nullable(),
});

export type NewRecordingInput = z.input<typeof newRecordingSchema>;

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
 * overwriting it (1,000 chunks is over 80 minutes of speech).
 */
export const RESUME_INDEX_GAP = 1_000;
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

/** Stop & Save: the chunks not uploaded yet (possibly none) and the final duration. */
export const finalizeRecordingSchema = z.object({
  recordingId: idSchema,
  seconds,
  chunks: chunkList,
});

export type FinalizeRecordingInput = z.input<typeof finalizeRecordingSchema>;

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

/**
 * The route answers with the assistant's text as a stream (text/plain). If
 * something goes wrong after the text has started, the stream ends with this
 * marker followed by the message for the red error line. Failures before the
 * stream starts are a JSON `{ error }` with an error status instead.
 */
export const AI_STREAM_ERROR_MARKER = "\u001e";

export type AiChatError = { error: string };
