import { NextResponse, type NextRequest } from "next/server";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getOrCreateCover } from "@/lib/rag/cover";

export const maxDuration = 60;

/**
 * The brochure's cover (page 1) as a small WebP, for the Brochures page cards.
 * Served same-origin so it caches in the browser and needs no public bucket.
 */
export async function GET(_request: NextRequest, ctx: RouteContext<"/api/documents/[id]/cover">) {
  if (!(await getCurrentUser())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await ctx.params;

  // Read through the user's client so RLS decides visibility.
  const supabase = await createClient();
  const { data: doc } = await supabase
    .from("documents")
    .select("id,storage_path,cover_path")
    .eq("id", id)
    .maybeSingle();
  if (!doc) return NextResponse.json({ error: "Not found" }, { status: 404 });

  try {
    const image = await getOrCreateCover(createAdminClient(), doc);
    if (!image) return NextResponse.json({ error: "No cover" }, { status: 404 });
    return new Response(Buffer.from(image), {
      headers: {
        "Content-Type": "image/webp",
        "Cache-Control": "private, max-age=86400, stale-while-revalidate=604800",
      },
    });
  } catch (error) {
    console.error(`[cover] ${id}:`, (error as Error).message);
    return NextResponse.json({ error: "Cover unavailable" }, { status: 404 });
  }
}
