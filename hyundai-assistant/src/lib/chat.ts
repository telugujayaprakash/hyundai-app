/** Shared chat types (server and client). */

export type ChatSource = {
  n: number;               // the [S#] number used in the answer text
  documentId: string;
  title: string;
  vehicleModel: string | null;
  page: number;
  section: string | null;
};

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources: ChatSource[];
  created_at: string;
};

export type ConversationSummary = { id: string; title: string; updated_at: string };

/** Events streamed by POST /api/chat as newline-delimited JSON. */
export type ChatStreamEvent =
  | { type: "start"; conversationId: string; title: string; userMessageId: string }
  | { type: "sources"; sources: ChatSource[] } // all retrieved excerpts, so citations link while streaming
  | { type: "delta"; text: string }
  | { type: "done"; messageId: string; sources: ChatSource[] }
  | { type: "error"; message: string };

export const MAX_MESSAGE_CHARS = 2000;
