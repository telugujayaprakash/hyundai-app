import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import type { Content } from "@google/genai";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import { streamWithFallback, GeminiConfigError } from "@/lib/ai/gemini";
import { retrieve, type LibraryEntry } from "@/lib/rag/retrieve";
import { SYSTEM_PROMPT, buildGroundedTurn, citedSources } from "@/lib/rag/prompt";
import { MAX_MESSAGE_CHARS, type ChatStreamEvent } from "@/lib/chat";

// Free-tier Gemini can be slow when models are overloaded and we fall back; leave headroom.
export const maxDuration = 300;

const BodySchema = z.object({
  conversationId: z.uuid().nullable().optional(),
  message: z.string().trim().min(1).max(MAX_MESSAGE_CHARS),
});

const HISTORY_MESSAGES = 8;

/**
 * Answers one chat message, streamed as newline-delimited JSON events (see ChatStreamEvent).
 * Retrieval happens per question; earlier turns are passed as plain conversation history.
 */
export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = BodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: `Messages must be 1–${MAX_MESSAGE_CHARS} characters.` }, { status: 400 });
  }
  const { message } = parsed.data;
  const supabase = await createClient();

  // ── Conversation (create on first message) ─────────────────────────────────
  let conversationId = parsed.data.conversationId ?? null;
  let title: string;
  if (conversationId) {
    const { data: conv } = await supabase.from("conversations").select("id,title").eq("id", conversationId).maybeSingle();
    if (!conv) return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
    title = conv.title;
  } else {
    title = message.length > 60 ? `${message.slice(0, 57).trimEnd()}…` : message;
    const { data: conv, error } = await supabase
      .from("conversations")
      .insert({ user_id: user.id, title })
      .select("id")
      .single();
    if (error) return NextResponse.json({ error: "Could not start a conversation" }, { status: 500 });
    conversationId = conv.id;
  }

  // ── History (and reuse of an unanswered identical message on retry) ────────
  const { data: previous } = await supabase
    .from("messages")
    .select("id,role,content")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(HISTORY_MESSAGES + 1);
  const history = (previous ?? []).reverse();

  let userMessageId: string;
  const last = history.at(-1);
  if (last && last.role === "user" && last.content === message) {
    userMessageId = last.id; // retry after a failed answer — don't duplicate the question
    history.pop();
  } else {
    const { data: inserted, error } = await supabase
      .from("messages")
      .insert({ conversation_id: conversationId, user_id: user.id, role: "user", content: message })
      .select("id")
      .single();
    if (error) return NextResponse.json({ error: "Could not save your message" }, { status: 500 });
    userMessageId = inserted.id;
  }

  const { data: libraryRows } = await supabase
    .from("documents")
    .select("vehicle_model,title")
    .eq("status", "ready")
    .order("vehicle_model");
  const library = (libraryRows ?? []) as LibraryEntry[];

  const encoder = new TextEncoder();
  const convId = conversationId!;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: ChatStreamEvent) => controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      send({ type: "start", conversationId: convId, title, userMessageId });

      let answer = "";
      let sources: Awaited<ReturnType<typeof buildGroundedTurn>>["sources"] = [];
      try {
        if (library.length === 0) {
          answer =
            "There are no processed brochures in the library yet, so I can't answer from official information. " +
            "Upload Hyundai PDF brochures on the **Brochures** page (for example the Alcazar, Creta, i20 and Aura), " +
            "wait for them to show **Ready**, and ask again.";
          send({ type: "delta", text: answer });
        } else {
          const recentUser = history.filter((m) => m.role === "user").map((m) => m.content).slice(-3);
          const retrieval = await retrieve(supabase, message, recentUser, library);
          const turn = buildGroundedTurn(message, retrieval, library);
          sources = turn.sources;
          send({ type: "sources", sources });

          const contents: Content[] = [
            ...history.map((m) => ({
              role: m.role === "assistant" ? "model" : "user",
              // Old [S#] markers refer to old excerpt numbers — strip them from history.
              parts: [{ text: m.content.replace(/\[S\d+\]/g, "") }],
            })),
            { role: "user", parts: [{ text: turn.text }] },
          ];

          for await (const { text } of streamWithFallback(
            { contents, config: { systemInstruction: SYSTEM_PROMPT, temperature: 0.2, maxOutputTokens: 8192 } },
            "chat",
          )) {
            if (request.signal.aborted) break;
            answer += text;
            send({ type: "delta", text });
          }
        }

        if (!answer.trim()) throw new Error("Empty answer");
        if (request.signal.aborted) answer += "\n\n_(Stopped)_";

        const used = citedSources(answer, sources);
        const { data: saved } = await supabase
          .from("messages")
          .insert({ conversation_id: convId, user_id: user.id, role: "assistant", content: answer, sources: used })
          .select("id")
          .single();
        await supabase.from("conversations").update({ title }).eq("id", convId); // bumps updated_at
        send({ type: "done", messageId: saved?.id ?? crypto.randomUUID(), sources: used });
      } catch (error) {
        console.error("[chat] failed:", error);
        const msg =
          error instanceof GeminiConfigError
            ? error.message
            : "The assistant is temporarily unavailable (the AI service is busy). Please try again in a moment.";
        if (answer.trim()) {
          // Keep what was streamed so far.
          await supabase.from("messages").insert({
            conversation_id: convId,
            user_id: user.id,
            role: "assistant",
            content: `${answer}\n\n_(Answer interrupted)_`,
            sources: citedSources(answer, sources),
          });
        }
        send({ type: "error", message: msg });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
}
