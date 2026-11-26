import type { Metadata } from "next";
import { ChatView } from "./chat-view";

export const metadata: Metadata = { title: "Chat · Hyundai Assistant" };

export default function NewChatPage() {
  return <ChatView key="new" conversationId={null} initialMessages={[]} />;
}
