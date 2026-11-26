import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import { DOCUMENT_COLUMNS, type BrochureDocument } from "@/lib/documents";
import { BrochureLibrary } from "./brochure-library";

export const metadata: Metadata = { title: "Brochures · Hyundai Assistant" };

export default async function DocumentsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/documents");

  const supabase = await createClient();
  const { data } = await supabase
    .from("documents")
    .select(DOCUMENT_COLUMNS)
    .order("created_at", { ascending: false });

  return <BrochureLibrary initialDocuments={(data ?? []) as BrochureDocument[]} userId={user.id} />;
}
