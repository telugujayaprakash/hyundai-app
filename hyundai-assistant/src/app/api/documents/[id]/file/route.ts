import { NextResponse, type NextRequest } from "next/server";
import { createClient, getCurrentUser } from "@/lib/supabase/server";

/** Opens the original PDF via a short-lived signed URL (the bucket is private). */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/documents/[id]/file">) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await ctx.params;

  const supabase = await createClient();
  const { data: doc } = await supabase.from("documents").select("storage_path").eq("id", id).maybeSingle();
  if (!doc) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const { data, error } = await supabase.storage.from("brochures").createSignedUrl(doc.storage_path, 60 * 10);
  if (error || !data) return NextResponse.json({ error: "File unavailable" }, { status: 404 });

  // Optional #page=N jumps the browser's PDF viewer to a cited page.
  const page = Number(request.nextUrl.searchParams.get("page"));
  return NextResponse.redirect(page > 0 ? `${data.signedUrl}#page=${page}` : data.signedUrl);
}
