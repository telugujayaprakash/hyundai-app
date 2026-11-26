import { NextResponse, after, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { triggerProcessing } from "@/lib/rag/process";

/** Re-queues a failed brochure, resuming from the last page that finished. */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/documents/[id]/retry">) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await ctx.params;

  const db = createAdminClient();
  const { data: doc } = await db.from("documents").select("status,uploaded_by").eq("id", id).maybeSingle();
  if (!doc) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (doc.uploaded_by !== user.id) {
    return NextResponse.json({ error: "Only the uploader can retry this brochure" }, { status: 403 });
  }
  if (doc.status !== "failed") return NextResponse.json({ error: "Only failed brochures can be retried" }, { status: 409 });

  await db
    .from("documents")
    .update({ status: "processing", status_message: "Queued for retry", attempts: 0, lease_until: null })
    .eq("id", id);

  const origin = request.nextUrl.origin;
  after(() => triggerProcessing(origin, id));
  return NextResponse.json({ status: "processing" }, { status: 202 });
}
