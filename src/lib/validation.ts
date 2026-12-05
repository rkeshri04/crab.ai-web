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
/** A chunk is written every few seconds, so a day-long recording needs about 17,000. */
export const MAX_CHUNK_INDEX = 49_999;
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
