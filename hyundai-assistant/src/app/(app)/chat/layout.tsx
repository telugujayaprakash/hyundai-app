import { createClient } from "@/lib/supabase/server";
import type { ConversationSummary } from "@/lib/chat";
import { ChatProvider } from "./chat-context";
import { ChatSidebar } from "./chat-sidebar";

export default async function ChatLayout({ children }: LayoutProps<"/chat">) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("conversations")
    .select("id,title,updated_at")
    .order("updated_at", { ascending: false })
    .limit(100);

  return (
    <ChatProvider initial={(data ?? []) as ConversationSummary[]}>
      {/* Full height below the 56px header; the message list scrolls internally. */}
      <div className="flex h-[calc(100dvh-3.5rem)] min-h-0">
        <aside className="hidden w-72 shrink-0 border-r bg-muted/30 lg:flex lg:flex-col">
          <ChatSidebar />
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">{children}</div>
      </div>
    </ChatProvider>
  );
}
