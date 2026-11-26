"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { MessageSquare, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useChat } from "./chat-context";

/** Conversation list. Rendered in the desktop sidebar and inside the mobile sheet. */
export function ChatSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { conversations, removeConversation } = useChat();
  const pathname = usePathname();
  const router = useRouter();

  const remove = async (id: string, title: string) => {
    const res = await fetch(`/api/conversations/${id}`, { method: "DELETE" });
    if (!res.ok) return toast.error("Couldn't delete the conversation");
    removeConversation(id);
    toast.success(`Deleted “${title}”`);
    if (pathname === `/chat/${id}`) router.push("/chat");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="p-3">
        <Button
          variant="outline"
          className="h-9 w-full justify-start bg-background"
          nativeButton={false}
          render={<Link href="/chat" onClick={onNavigate} />}
        >
          <Plus /> New chat
        </Button>
      </div>
      <p className="px-4 pb-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Recent</p>
      <nav aria-label="Conversations" className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {conversations.length === 0 ? (
          <p className="px-2 py-6 text-center text-xs text-muted-foreground">Your conversations will appear here.</p>
        ) : (
          <ul className="space-y-0.5">
            {conversations.map((c) => {
              const active = pathname === `/chat/${c.id}`;
              return (
                <li key={c.id} className="group relative">
                  <Link
                    href={`/chat/${c.id}`}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-2 rounded-lg py-2 pr-9 pl-2.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-ring",
                      active ? "bg-accent font-medium text-accent-foreground" : "text-foreground/80 hover:bg-muted",
                    )}
                  >
                    <MessageSquare className="size-3.5 shrink-0 opacity-60" aria-hidden />
                    <span className="truncate">{c.title}</span>
                  </Link>
                  <button
                    type="button"
                    onClick={() => remove(c.id, c.title)}
                    aria-label={`Delete conversation “${c.title}”`}
                    className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-md p-1 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:bg-background hover:text-destructive focus-visible:opacity-100"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </nav>
    </div>
  );
}
