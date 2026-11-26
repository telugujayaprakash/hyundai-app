"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  CarFront,
  FileText,
  Menu,
  RotateCcw,
  Scale,
  ShieldCheck,
  Sparkles,
  Square,
  ListChecks,
  AlertCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { MAX_MESSAGE_CHARS, type ChatMessage, type ChatSource, type ChatStreamEvent } from "@/lib/chat";
import { useChat } from "./chat-context";
import { ChatSidebar } from "./chat-sidebar";
import { Markdown, sourceLabel, sourceUrl } from "./markdown";

type UiMessage = ChatMessage & { streaming?: boolean; error?: string; liveSources?: ChatSource[] };

const SUGGESTIONS = [
  { icon: ListChecks, label: "Feature list", prompt: "List the key features of the Hyundai Alcazar." },
  { icon: Scale, label: "Compare models", prompt: "Compare the Alcazar and the Creta on engine, safety, comfort, technology and performance." },
  { icon: ShieldCheck, label: "Compare variants", prompt: "Compare the Alcazar variants. What does each variant add?" },
  {
    icon: Sparkles,
    label: "Get a recommendation",
    prompt:
      "I mostly drive in the city with a family of four and want good safety and an automatic. Should I buy the i20 or the Aura?",
  },
];

export function ChatView({
  conversationId: initialId,
  initialMessages,
  embedded = false,
  initialInput,
  onConversationId,
}: {
  conversationId: string | null;
  initialMessages: ChatMessage[];
  /** Compact mode for the floating chat panel: no page chrome, URL left alone. */
  embedded?: boolean;
  /** Pre-filled question (e.g. "Tell me about the Hyundai i20"). */
  initialInput?: string;
  onConversationId?: (id: string) => void;
}) {
  const { upsertConversation } = useChat();
  const [conversationId, setConversationId] = useState(initialId);
  const [messages, setMessages] = useState<UiMessage[]>(initialMessages);
  const [input, setInput] = useState(initialInput ?? "");
  const [busy, setBusy] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Keep the view pinned to the newest text while streaming, unless the user scrolled up.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const patchLast = (fn: (m: UiMessage) => UiMessage) =>
    setMessages((prev) => (prev.length ? [...prev.slice(0, -1), fn(prev[prev.length - 1])] : prev));

  async function send(text: string) {
    const message = text.trim();
    if (!message || busy) return;
    setBusy(true);
    setInput("");
    stickToBottom.current = true;

    const now = new Date().toISOString();
    setMessages((prev) => {
      // Retrying a failed answer: drop the failed bubble instead of re-adding the question.
      const lastTwo = prev.slice(-2);
      const isRetry = lastTwo[1]?.error && lastTwo[0]?.role === "user" && lastTwo[0].content === message;
      const base = isRetry ? prev.slice(0, -1) : [...prev, { id: `u-${now}`, role: "user" as const, content: message, sources: [], created_at: now }];
      return [...base, { id: `a-${now}`, role: "assistant", content: "", sources: [], created_at: now, streaming: true }];
    });

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId, message }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? `Request failed (${res.status})`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          handleEvent(JSON.parse(line) as ChatStreamEvent);
        }
      }
    } catch (error) {
      if ((error as Error).name === "AbortError") {
        patchLast((m) => ({ ...m, streaming: false, content: m.content ? `${m.content}\n\n_(Stopped)_` : "_(Stopped)_" }));
      } else {
        patchLast((m) => ({ ...m, streaming: false, error: (error as Error).message }));
      }
    } finally {
      abortRef.current = null;
      setBusy(false);
      textareaRef.current?.focus();
    }

    function handleEvent(event: ChatStreamEvent) {
      switch (event.type) {
        case "start":
          if (!conversationId) {
            setConversationId(event.conversationId);
            // Update the URL without remounting this view mid-stream (full page only).
            if (!embedded) window.history.replaceState(null, "", `/chat/${event.conversationId}`);
            onConversationId?.(event.conversationId);
          }
          upsertConversation({ id: event.conversationId, title: event.title, updated_at: new Date().toISOString() });
          break;
        case "sources":
          patchLast((m) => ({ ...m, liveSources: event.sources }));
          break;
        case "delta":
          patchLast((m) => ({ ...m, content: m.content + event.text }));
          break;
        case "done":
          patchLast((m) => ({ ...m, id: event.messageId, streaming: false, sources: event.sources, liveSources: undefined }));
          break;
        case "error":
          patchLast((m) => ({ ...m, streaming: false, error: event.message }));
          break;
      }
    }
  }

  const lastUserMessage = [...messages].reverse().find((m) => m.role === "user")?.content;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Mobile: open the conversation list */}
      {!embedded && (
      <>
      <div className="flex items-center gap-2 border-b px-3 py-2 lg:hidden">
        <Button variant="ghost" size="icon-sm" aria-label="Open conversations" onClick={() => setSheetOpen(true)}>
          <Menu />
        </Button>
        <span className="truncate text-sm font-medium">Chat</span>
      </div>
      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent side="left" className="w-80 p-0">
          <SheetHeader className="border-b">
            <SheetTitle>Conversations</SheetTitle>
          </SheetHeader>
          <ChatSidebar onNavigate={() => setSheetOpen(false)} />
        </SheetContent>
      </Sheet>
      </>
      )}

      <div
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        <div className={cn("mx-auto w-full max-w-3xl", embedded ? "px-4 py-4" : "px-4 py-6 sm:px-6")}>
          {messages.length === 0 ? (
            <Welcome onPick={send} disabled={busy} compact={embedded} />
          ) : (
            <ol className="space-y-6" aria-live="polite">
              {messages.map((m, i) => (
                <li key={m.id}>
                  {m.role === "user" ? (
                    <div className="flex justify-end">
                      <div className="max-w-[85%] rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-sm whitespace-pre-wrap text-primary-foreground">
                        {m.content}
                      </div>
                    </div>
                  ) : (
                    <AssistantMessage
                      message={m}
                      onRetry={i === messages.length - 1 && lastUserMessage ? () => send(lastUserMessage) : undefined}
                    />
                  )}
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
        className={cn("border-t bg-background/95", embedded ? "px-3 pt-3 pb-3" : "px-4 pt-3 pb-4 sm:px-6")}
      >
        <div className="mx-auto flex w-full max-w-3xl items-end gap-2 rounded-2xl border bg-background p-2 shadow-sm focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/30">
          <label htmlFor="chat-input" className="sr-only">
            Ask about Hyundai models
          </label>
          <textarea
            id="chat-input"
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value.slice(0, MAX_MESSAGE_CHARS))}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send(input);
              }
            }}
            rows={1}
            autoFocus={embedded}
            placeholder={embedded ? "Ask about any Hyundai…" : "Ask about specs, variants, comparisons or which car suits you…"}
            className="field-sizing-content max-h-48 min-h-9 flex-1 resize-none bg-transparent px-2 py-1.5 text-sm outline-none placeholder:text-muted-foreground"
          />
          {busy ? (
            <Button type="button" size="icon" variant="outline" aria-label="Stop generating" onClick={() => abortRef.current?.abort()}>
              <Square className="size-3.5 fill-current" />
            </Button>
          ) : (
            <Button type="submit" size="icon" aria-label="Send message" disabled={!input.trim()}>
              <ArrowUp />
            </Button>
          )}
        </div>
        {!embedded && (
          <p className="mx-auto mt-2 max-w-3xl text-center text-[11px] text-muted-foreground">
            Answers come only from the uploaded brochures. Check prices and availability with a dealer.
          </p>
        )}
      </form>
    </div>
  );
}

function Welcome({ onPick, disabled, compact = false }: { onPick: (prompt: string) => void; disabled: boolean; compact?: boolean }) {
  if (compact) {
    return (
      <div className="py-2">
        <p className="text-sm font-medium">Ask about any Hyundai with an uploaded brochure.</p>
        <p className="mt-1 text-xs text-muted-foreground">Answers cite the brochure page they came from.</p>
        <div className="mt-4 space-y-2">
          {SUGGESTIONS.map(({ icon: Icon, label, prompt }) => (
            <button
              key={label}
              type="button"
              disabled={disabled}
              onClick={() => onPick(prompt)}
              className="flex w-full items-start gap-2.5 rounded-lg border bg-card px-3 py-2.5 text-left text-[13px] transition-colors hover:border-primary/40 hover:bg-accent/50 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60"
            >
              <Icon className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden />
              <span className="text-foreground/90">{prompt}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center py-6 text-center sm:py-12">
      <span className="grid size-12 place-items-center rounded-2xl bg-primary text-primary-foreground">
        <CarFront className="size-6" aria-hidden />
      </span>
      <h1 className="mt-4 text-2xl font-semibold tracking-tight">How can I help you choose?</h1>
      <p className="mt-2 max-w-md text-sm text-muted-foreground">
        Ask about any Hyundai with an uploaded brochure. Every answer cites the brochure page it came from.
      </p>
      <div className="mt-8 grid w-full gap-3 sm:grid-cols-2">
        {SUGGESTIONS.map(({ icon: Icon, label, prompt }) => (
          <button
            key={label}
            type="button"
            disabled={disabled}
            onClick={() => onPick(prompt)}
            className="group rounded-xl border bg-card p-4 text-left transition-colors hover:border-primary/40 hover:bg-accent/50 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60"
          >
            <span className="flex items-center gap-2 text-xs font-medium text-primary">
              <Icon className="size-3.5" aria-hidden /> {label}
            </span>
            <span className="mt-1.5 block text-sm text-foreground/90">{prompt}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function AssistantMessage({ message, onRetry }: { message: UiMessage; onRetry?: () => void }) {
  const linkSources = message.liveSources ?? message.sources;
  return (
    <div className="flex gap-3">
      <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground">
        <CarFront className="size-4" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        {message.content ? (
          <Markdown text={message.content} sources={linkSources} />
        ) : message.streaming ? (
          <Thinking />
        ) : null}

        {message.streaming && message.content && (
          <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse rounded-sm bg-primary/60 align-middle" aria-hidden />
        )}

        {message.error && (
          <div role="alert" className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            <AlertCircle className="size-4 shrink-0" aria-hidden />
            <span className="flex-1">{message.error}</span>
            {onRetry && (
              <Button size="sm" variant="outline" onClick={onRetry}>
                <RotateCcw /> Retry
              </Button>
            )}
          </div>
        )}

        {!message.streaming && message.sources.length > 0 && <SourceList sources={message.sources} />}
      </div>
    </div>
  );
}

function Thinking() {
  return (
    <div className="flex items-center gap-2 py-1 text-sm text-muted-foreground" role="status">
      <span className="flex gap-1" aria-hidden>
        {[0, 150, 300].map((d) => (
          <span key={d} className="size-1.5 animate-bounce rounded-full bg-primary/60" style={{ animationDelay: `${d}ms` }} />
        ))}
      </span>
      Searching the brochures…
    </div>
  );
}

const SOURCES_SHOWN = 4;

function SourceList({ sources }: { sources: ChatSource[] }) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? sources : sources.slice(0, SOURCES_SHOWN);
  const hidden = sources.length - shown.length;
  return (
    <div className="mt-4">
      <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        Sources ({sources.length})
      </p>
      <ul className="flex flex-wrap gap-2">
        {shown.map((s) => (
          <li key={s.n}>
            <a
              href={sourceUrl(s)}
              target="_blank"
              rel="noopener"
              className={cn(
                "inline-flex max-w-72 items-center gap-1.5 rounded-lg border bg-card px-2.5 py-1.5 text-xs transition-colors",
                "hover:border-primary/40 hover:bg-accent/50 focus-visible:outline-2 focus-visible:outline-ring",
              )}
              title={`Open ${sourceLabel(s)}`}
            >
              <span className="grid size-4 shrink-0 place-items-center rounded bg-accent text-[10px] font-semibold text-accent-foreground">
                {s.n}
              </span>
              <FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <span className="truncate">{sourceLabel(s)}</span>
            </a>
          </li>
        ))}
        {(hidden > 0 || expanded) && sources.length > SOURCES_SHOWN && (
          <li>
            <button
              type="button"
              onClick={() => setExpanded((e) => !e)}
              className="h-full rounded-lg border border-dashed px-2.5 py-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              {expanded ? "Show less" : `Show ${hidden} more`}
            </button>
          </li>
        )}
      </ul>
    </div>
  );
}
