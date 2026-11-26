import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createClient, getCurrentUser } from "@/lib/supabase/server";

const RenameSchema = z.object({ title: z.string().trim().min(1).max(120) });

/** Rename a conversation (owner only — enforced by RLS). */
export async function PATCH(request: NextRequest, ctx: RouteContext<"/api/conversations/[id]">) {
  if (!(await getCurrentUser())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const parsed = RenameSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid title" }, { status: 400 });

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("conversations")
    .update({ title: parsed.data.title })
    .eq("id", id)
    .select("id,title,updated_at")
    .maybeSingle();
  if (error) return NextResponse.json({ error: "Could not rename" }, { status: 500 });
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ conversation: data });
}

/** Delete a conversation and its messages (owner only). */
export async function DELETE(_request: NextRequest, ctx: RouteContext<"/api/conversations/[id]">) {
  if (!(await getCurrentUser())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const supabase = await createClient();
  const { data, error } = await supabase.from("conversations").delete().eq("id", id).select("id");
  if (error) return NextResponse.json({ error: "Could not delete" }, { status: 500 });
  if (!data?.length) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return new NextResponse(null, { status: 204 });
}
