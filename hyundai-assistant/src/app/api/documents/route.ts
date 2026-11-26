import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import { DOCUMENT_COLUMNS, MAX_UPLOAD_BYTES } from "@/lib/documents";
import { normalizeVehicleModel } from "@/lib/vehicles";

/** List every brochure in the shared library (newest first). */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("documents")
    .select(DOCUMENT_COLUMNS)
    .order("created_at", { ascending: false });
  if (error) return NextResponse.json({ error: "Could not load brochures" }, { status: 500 });

  return NextResponse.json({ documents: data, userId: user.id });
}

const CreateSchema = z.object({
  title: z.string().trim().min(1).max(200),
  fileName: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .refine((n) => n.toLowerCase().endsWith(".pdf"), "Only PDF files are supported"),
  fileSize: z.number().int().positive().max(MAX_UPLOAD_BYTES, "Files must be 50 MB or smaller"),
  vehicleModel: z.string().trim().max(60).nullable().optional(),
});

/**
 * Registers a brochure and returns where the browser should upload the PDF.
 * The file itself goes straight from the browser to Supabase Storage (not through
 * this server), which avoids the hosting platform's request-size limit.
 */
export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = CreateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request" }, { status: 400 });
  }
  const { title, fileName, fileSize, vehicleModel } = parsed.data;

  const id = crypto.randomUUID();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("documents")
    .insert({
      id,
      title,
      file_name: fileName,
      file_size_bytes: fileSize,
      storage_path: `${user.id}/${id}.pdf`,
      vehicle_model: normalizeVehicleModel(vehicleModel) ?? normalizeVehicleModel(title) ?? normalizeVehicleModel(fileName),
      uploaded_by: user.id,
    })
    .select(DOCUMENT_COLUMNS)
    .single();

  if (error) return NextResponse.json({ error: "Could not register the brochure" }, { status: 500 });
  return NextResponse.json({ document: data }, { status: 201 });
}
