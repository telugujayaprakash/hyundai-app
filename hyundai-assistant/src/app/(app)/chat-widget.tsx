"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CarFront, Maximize2, MessageCircle, SquarePen, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ChatProvider } from "./chat/chat-context";
import { ChatView } from "./chat/chat-view";

/**
 * Floating chat bubble (bottom-right) that opens a compact assistant panel.
 * The panel stays mounted while closed, so a conversation survives close/reopen.
 * `seed` + `seedNonce` let the page open it with a pre-filled question.
 */
export function ChatWidget({
  open,
  onOpenChange,
  seed,
  seedNonce,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  seed?: string;
  seedNonce?: number;
}) {
  const [session, setSession] = useState({ key: 0, seed: undefined as string | undefined });
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [lastNonce, setLastNonce] = useState(seedNonce);
  const panelRef = useRef<HTMLDivElement>(null);

  // A new seeded question ("Ask about this car") starts a fresh conversation.
  if (seedNonce !== lastNonce) {
    setLastNonce(seedNonce);
    setSession((s) => ({ key: s.key + 1, seed }));
    setConversationId(null);
  }

  const newChat = () => {
    setSession((s) => ({ key: s.key + 1, seed: undefined }));
    setConversationId(null);
  };

  // Focus the message box on open; Escape closes the panel.
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => panelRef.current?.querySelector<HTMLTextAreaElement>("textarea")?.focus(), 50);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onOpenChange(false);
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onOpenChange, session.key]);

  return (
    <>
      <div
        ref={panelRef}
        role="dialog"
        aria-label="Hyundai Assistant chat"
        aria-hidden={!open}
        className={cn(
          "fixed z-50 flex flex-col overflow-hidden border bg-background shadow-2xl",
          // Full screen on phones, a floating card from sm up.
          "inset-0 sm:inset-auto sm:right-5 sm:bottom-24 sm:h-[min(640px,calc(100dvh-8rem))] sm:w-[420px] sm:rounded-2xl",
          "origin-bottom-right transition-[opacity,transform] duration-200 motion-reduce:transition-none",
          open ? "scale-100 opacity-100" : "pointer-events-none invisible scale-95 opacity-0",
        )}
      >
        <header className="flex items-center gap-2.5 border-b bg-[oklch(0.24_0.07_255)] px-4 py-3 text-white">
          <span className="grid size-8 place-items-center rounded-lg bg-white/15">
            <CarFront className="size-4" aria-hidden />
          </span>
          <div className="min-w-0 flex-1 leading-tight">
            <p className="text-sm font-semibold">Hyundai Assistant</p>
            <p className="text-[11px] text-white/65">Answers from the brochures, with sources</p>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-white hover:bg-white/15 hover:text-white"
            aria-label="New chat"
            title="New chat"
            onClick={newChat}
          >
            <SquarePen />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-white hover:bg-white/15 hover:text-white"
            aria-label="Open full screen"
            title="Open full screen"
            nativeButton={false}
            render={<Link href={conversationId ? `/chat/${conversationId}` : "/chat"} />}
          >
            <Maximize2 />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-white hover:bg-white/15 hover:text-white"
            aria-label="Close chat"
            onClick={() => onOpenChange(false)}
          >
            <X />
          </Button>
        </header>

        <ChatProvider initial={[]}>
          <ChatView
            key={session.key}
            embedded
            conversationId={null}
            initialMessages={[]}
            initialInput={session.seed}
            onConversationId={setConversationId}
          />
        </ChatProvider>
      </div>

      <button
        type="button"
        onClick={() => onOpenChange(!open)}
        aria-label={open ? "Close chat" : "Ask the assistant"}
        aria-expanded={open}
        className={cn(
          "fixed right-5 bottom-5 z-50 grid size-14 place-items-center rounded-full bg-primary text-primary-foreground shadow-lg",
          "transition-transform hover:scale-105 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none",
          open && "max-sm:hidden",
        )}
      >
        {open ? <X className="size-6" aria-hidden /> : <MessageCircle className="size-6" aria-hidden />}
      </button>
    </>
  );
}
