import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { DOCUMENT_COLUMNS } from "@/lib/documents";
import { normalizeVehicleModel } from "@/lib/vehicles";

const UpdateSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  vehicleModel: z.string().trim().max(60).nullable().optional(),
});

/** Rename a brochure or correct its vehicle model (uploader only — enforced by RLS). */
export async function PATCH(request: NextRequest, ctx: RouteContext<"/api/documents/[id]">) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await ctx.params;

  const parsed = UpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  const fields: Record<string, unknown> = {};
  if (parsed.data.title !== undefined) fields.title = parsed.data.title;
  if (parsed.data.vehicleModel !== undefined) {
    const model = normalizeVehicleModel(parsed.data.vehicleModel);
    if (parsed.data.vehicleModel && !model) {
      return NextResponse.json({ error: "Unknown vehicle model" }, { status: 400 });
    }
    fields.vehicle_model = model;
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("documents")
    .update(fields)
    .eq("id", id)
    .select(DOCUMENT_COLUMNS)
    .maybeSingle();
  if (error) return NextResponse.json({ error: "Could not update the brochure" }, { status: 500 });
  if (!data) return NextResponse.json({ error: "Only the uploader can edit this brochure" }, { status: 403 });

  // Keep the retrieval filter in sync with the corrected model.
  if ("vehicle_model" in fields) {
    await createAdminClient().from("document_chunks").update({ vehicle_model: fields.vehicle_model }).eq("document_id", id);
  }
  return NextResponse.json({ document: data });
}

/** Delete a brochure, its file and its search index (uploader only). */
export async function DELETE(_request: NextRequest, ctx: RouteContext<"/api/documents/[id]">) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await ctx.params;

  const supabase = await createClient();
  const { data: doc } = await supabase
    .from("documents")
    .select("id,uploaded_by,storage_path")
    .eq("id", id)
    .maybeSingle();
  if (!doc) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (doc.uploaded_by !== user.id) {
    return NextResponse.json({ error: "Only the uploader can delete this brochure" }, { status: 403 });
  }

  // Row first (chunks cascade), then the file. A leftover file is harmless; a row
  // pointing at a missing file would show up as a broken brochure.
  const { error } = await supabase.from("documents").delete().eq("id", id);
  if (error) return NextResponse.json({ error: "Could not delete the brochure" }, { status: 500 });
  await supabase.storage.from("brochures").remove([doc.storage_path]);

  return new NextResponse(null, { status: 204 });
}
