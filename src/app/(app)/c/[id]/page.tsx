import { notFound } from "next/navigation";
import { idSchema } from "@/lib/validation";
import { getChat } from "@/server/queries";
import { ChatScreen } from "./ChatScreen";

/**
 * "/c/[id]": a saved chat, read on the server. An unknown id, or someone else's
 * chat, shows the 404 page instead.
 */
export default async function SavedChatPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!idSchema.safeParse(id).success) notFound();

  const chat = await getChat(id);
  if (!chat) notFound();

  return <ChatScreen key={chat.id} chat={chat} />;
}
