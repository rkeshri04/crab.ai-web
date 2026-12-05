"use server";

import "server-only";
import { createClient } from "@/lib/supabase/server";
import { deleteChatSchema, renameChatSchema, sendChatMessageSchema, stopChatAnswerSchema } from "@/lib/validation";
import { CHAT_GONE, chatFailed } from "@/server/chat-errors";
import { authorize } from "./authorize";
import type { ActionResult } from "./result";

/**
 * Changes to saved chats. Users can rename and delete their chats directly; the
 * messages can only be written through database functions, which check that the
 * chat and everything mentioned are the caller's. Answers are asked for through
 * POST /api/chat.
 */

/** Adds a question to a chat, or starts one with it, and returns the chat's id. */
export async function sendChatMessage(input: unknown): Promise<ActionResult<{ chatId: string }>> {
  const auth = await authorize(sendChatMessageSchema, input);
  if (auth.error !== undefined) return { error: auth.error };
  const { chatId, message, mentions } = auth.input;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("send_chat_message", {
    p_content: message,
    p_chat_id: chatId ?? undefined,
    p_mentions: mentions,
  });

  if (error) return { error: chatFailed("sendChatMessage", error, "Couldn't send your message. Try again.").error };
  return { data: { chatId: data } };
}

export async function renameChat(input: unknown): Promise<ActionResult<null>> {
  const auth = await authorize(renameChatSchema, input);
  if (auth.error !== undefined) return { error: auth.error };
  const { chatId, title } = auth.input;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("chats")
    .update({ title })
    .eq("id", chatId)
    .eq("user_id", auth.user.id)
    .select("id")
    .maybeSingle();

  if (error) return { error: chatFailed("renameChat", error, "Couldn't rename the chat. Try again.").error };
  return data ? { data: null } : { error: CHAT_GONE };
}

/** Deletes a chat and its messages for good; chats don't go to Trash. */
export async function deleteChat(input: unknown): Promise<ActionResult<null>> {
  const auth = await authorize(deleteChatSchema, input);
  if (auth.error !== undefined) return { error: auth.error };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("chats")
    .delete()
    .eq("id", auth.input.chatId)
    .eq("user_id", auth.user.id)
    .select("id")
    .maybeSingle();

  if (error) return { error: chatFailed("deleteChat", error, "Couldn't delete the chat. Try again.").error };
  return data ? { data: null } : { error: CHAT_GONE };
}

/**
 * Keeps what had arrived of a stopped answer and frees the chat for the next
 * question. If the answer was stored in the meantime, the token no longer holds
 * and this changes nothing.
 */
export async function stopChatAnswer(input: unknown): Promise<ActionResult<null>> {
  const auth = await authorize(stopChatAnswerSchema, input);
  if (auth.error !== undefined) return { error: auth.error };
  const { chatId, token, content, context } = auth.input;

  const supabase = await createClient();
  const { error } = await supabase.rpc("finish_chat_answer", {
    p_chat_id: chatId,
    p_token: token,
    p_content: content,
    p_status: "stopped",
    p_context: context,
  });

  if (error) return { error: chatFailed("stopChatAnswer", error, "Couldn't save the stopped answer.").error };
  return { data: null };
}
