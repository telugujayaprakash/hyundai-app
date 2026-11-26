"use client";

import { createContext, use, useCallback, useMemo, useState, type ReactNode } from "react";
import type { ConversationSummary } from "@/lib/chat";

type ChatContextValue = {
  conversations: ConversationSummary[];
  upsertConversation: (c: ConversationSummary) => void;
  removeConversation: (id: string) => void;
};

const ChatContext = createContext<ChatContextValue | null>(null);

/** Holds the sidebar's conversation list so the chat view can add/bump entries without a reload. */
export function ChatProvider({ initial, children }: { initial: ConversationSummary[]; children: ReactNode }) {
  const [conversations, setConversations] = useState(initial);

  const upsertConversation = useCallback((c: ConversationSummary) => {
    setConversations((prev) => [c, ...prev.filter((p) => p.id !== c.id)]);
  }, []);
  const removeConversation = useCallback((id: string) => {
    setConversations((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const value = useMemo(
    () => ({ conversations, upsertConversation, removeConversation }),
    [conversations, upsertConversation, removeConversation],
  );
  return <ChatContext value={value}>{children}</ChatContext>;
}

export function useChat() {
  const ctx = use(ChatContext);
  if (!ctx) throw new Error("useChat must be used inside ChatProvider");
  return ctx;
}
