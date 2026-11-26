import "server-only";
import { getDocumentProxy, renderPageAsImage } from "unpdf";
import type { SupabaseClient } from "@supabase/supabase-js";

const COVER_WIDTH = 720;

/** Renders page 1 of a brochure — almost always a full photo of the car — as a WebP. */
export async function renderCover(pdfBytes: Uint8Array): Promise<Uint8Array> {
  const pdf = await getDocumentProxy(pdfBytes.slice());
  return renderPageAsImage(pdf, 1, {
    canvasImport: () => import("@napi-rs/canvas"),
    width: COVER_WIDTH,
    format: "webp",
    quality: 0.8,
  });
}

/** Uploads a rendered cover and records it on the document. */
export async function saveCover(db: SupabaseClient, documentId: string, image: Uint8Array): Promise<string> {
  const path = `${documentId}.webp`;
  const { error } = await db.storage
    .from("covers")
    .upload(path, image, { contentType: "image/webp", upsert: true });
  if (error) throw error;
  await db.from("documents").update({ cover_path: path }).eq("id", documentId);
  return path;
}

/**
 * Returns the cover image for a brochure, creating it on first request for brochures
 * processed before covers existed. `db` must be the admin client.
 */
export async function getOrCreateCover(
  db: SupabaseClient,
  doc: { id: string; storage_path: string; cover_path: string | null },
): Promise<Uint8Array | null> {
  if (doc.cover_path) {
    const { data } = await db.storage.from("covers").download(doc.cover_path);
    if (data) return new Uint8Array(await data.arrayBuffer());
  }
  const { data: pdf } = await db.storage.from("brochures").download(doc.storage_path);
  if (!pdf) return null;
  const image = await renderCover(new Uint8Array(await pdf.arrayBuffer()));
  await saveCover(db, doc.id, image);
  return image;
}
