import { NextResponse, after, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { processDocument, triggerProcessing, verifyDocumentSignature } from "@/lib/rag/process";

// Processing runs after the response is sent, within this function's time limit.
export const maxDuration = 300;
const BUDGET_MS = 270_000;

/**
 * Starts (or resumes) processing a brochure and returns immediately (202).
 * Callers: the browser right after upload, the Brochures page when it sees a stalled
 * document, and this endpoint itself (signed) to continue a long brochure.
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/documents/[id]/process">) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const internal = verifyDocumentSignature(id, request.headers.get("x-internal-signature"));
  if (!internal && !(await getCurrentUser())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { data: doc } = await createAdminClient().from("documents").select("status").eq("id", id).maybeSingle();
  if (!doc) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (doc.status === "ready" || doc.status === "failed") {
    return NextResponse.json({ status: doc.status }, { status: 200 });
  }

  const startedAt = Date.now();
  const origin = request.nextUrl.origin;
  after(async () => {
    const result = await processDocument(id, startedAt + BUDGET_MS).catch((error) => {
      console.error(`[process] ${id} crashed:`, error);
      return { state: "continue" as const };
    });
    if (result.state === "continue") await triggerProcessing(origin, id);
  });

  return NextResponse.json({ status: "processing" }, { status: 202 });
}
