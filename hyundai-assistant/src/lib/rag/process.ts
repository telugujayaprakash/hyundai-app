import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { createAdminClient } from "@/lib/supabase/admin";
import { serverEnv, supabaseServerEnv } from "@/lib/env";
import { embed, toPgVector } from "@/lib/ai/embeddings";
import { GeminiConfigError } from "@/lib/ai/gemini";
import { normalizeVehicleModel } from "@/lib/vehicles";
import { chunkPages } from "./chunk";
import { countPages, extractPages, extractPlainText } from "./extract";
import { renderCover, saveCover } from "./cover";

export const MAX_PAGES = 80;
const LEASE_MS = 6 * 60_000;
const ROUND_BUDGET_MS = 150_000; // don't start a round with less time than this left (free-tier retries can be slow)
const MAX_ATTEMPTS = 3;

type DocRow = {
  id: string;
  title: string;
  file_name: string;
  storage_path: string;
  vehicle_model: string | null;
  status: string;
  page_count: number | null;
  pages_processed: number;
  attempts: number;
  cover_path: string | null;
};

export type ProcessResult =
  | { state: "busy" }      // another worker holds the lease
  | { state: "skipped" }   // nothing to do (ready/failed/missing)
  | { state: "continue" }  // more pages left — schedule another run
  | { state: "ready" }
  | { state: "failed"; message: string };

/**
 * Processes as many pages of a brochure as fit before `deadline`, then returns.
 * Safe to call repeatedly and concurrently: a lease ensures one worker at a time,
 * and each run resumes from `pages_processed`. Re-processing a page replaces its chunks.
 */
export async function processDocument(documentId: string, deadline: number): Promise<ProcessResult> {
  const db = createAdminClient();
  const now = new Date();

  // Claim the lease (only if free or expired).
  const { data: claimed, error: claimError } = await db
    .from("documents")
    .update({ status: "processing", lease_until: new Date(now.getTime() + LEASE_MS).toISOString() })
    .eq("id", documentId)
    .in("status", ["uploaded", "processing"])
    .or(`lease_until.is.null,lease_until.lt.${now.toISOString()}`)
    .select("id,title,file_name,storage_path,vehicle_model,status,page_count,pages_processed,attempts,cover_path")
    .maybeSingle<DocRow>();

  if (claimError) throw claimError;
  if (!claimed) {
    const { data: existing } = await db.from("documents").select("status").eq("id", documentId).maybeSingle();
    return existing && ["uploaded", "processing"].includes(existing.status) ? { state: "busy" } : { state: "skipped" };
  }

  const doc = claimed;
  const update = (fields: Record<string, unknown>) => db.from("documents").update(fields).eq("id", doc.id);

  try {
    let parallelCalls: number;
    let pagesPerCall: number;
    try {
      // Also fails fast if GEMINI_API_KEY is missing.
      ({ GEMINI_CONCURRENCY: parallelCalls, GEMINI_PAGES_PER_CALL: pagesPerCall } = serverEnv());
    } catch {
      throw new PermanentError("The server is missing GEMINI_API_KEY. Add it, then retry.");
    }

    const { data: blob, error: dlError } = await db.storage.from("brochures").download(doc.storage_path);
    if (dlError || !blob) throw new PermanentError("The PDF file is missing from storage. Please re-upload it.");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (String.fromCharCode(...bytes.slice(0, 5)) !== "%PDF-") {
      throw new PermanentError("This file isn't a valid PDF.");
    }

    let pdf: PDFDocument;
    try {
      pdf = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    } catch {
      throw new PermanentError("This PDF couldn't be opened — it may be corrupted or password-protected.");
    }

    // Cover image for the Brochures page (page 1). Cosmetic — never fails processing.
    if (!doc.cover_path) {
      await renderCover(bytes)
        .then((image) => saveCover(db, doc.id, image))
        .catch((e) => console.warn(`[process] ${doc.id} cover skipped:`, (e as Error).message));
    }

    const pageCount = doc.page_count ?? (await countPages(bytes));
    if (pageCount > MAX_PAGES) {
      throw new PermanentError(`This brochure has ${pageCount} pages; the limit is ${MAX_PAGES}.`);
    }
    if (doc.page_count == null) await update({ page_count: pageCount });

    const plainText = await extractPlainText(bytes).catch(() => [] as string[]);

    // Model: user's choice, else guess from title/file name, else detect from the pages.
    let vehicleModel =
      normalizeVehicleModel(doc.vehicle_model) ??
      normalizeVehicleModel(doc.title) ??
      normalizeVehicleModel(doc.file_name);
    if (vehicleModel && vehicleModel !== doc.vehicle_model) await update({ vehicle_model: vehicleModel });

    let next = doc.pages_processed + 1;
    while (next <= pageCount) {
      if (deadline - Date.now() < ROUND_BUDGET_MS) {
        await update({ lease_until: null });
        return { state: "continue" };
      }

      // One round: up to parallelCalls × pagesPerCall pages, read in parallel.
      const batches: number[][] = [];
      for (let p = next; p <= pageCount && batches.length < parallelCalls; p += pagesPerCall) {
        batches.push(range(p, Math.min(p + pagesPerCall - 1, pageCount)));
      }
      const roundEnd = batches[batches.length - 1].at(-1)!;
      await update({
        status_message: `Reading pages ${next}–${roundEnd} of ${pageCount}`,
        lease_until: new Date(Date.now() + LEASE_MS).toISOString(),
      });

      const results = await Promise.all(
        batches.map((pages) => extractPages(pdf, pages, plainText, { title: doc.title, vehicleModel })),
      );

      if (!vehicleModel) {
        vehicleModel = results.map((r) => normalizeVehicleModel(r.vehicleModel)).find(Boolean) ?? null;
        if (vehicleModel) await update({ vehicle_model: vehicleModel });
      }

      const pages = results.flatMap((r) => r.pages);
      const chunks = chunkPages(pages, { vehicleModel, title: doc.title });
      const vectors = await embed(
        chunks.map((c) => c.content),
        "document",
        chunks.map((c) => `${vehicleModel ? `Hyundai ${vehicleModel}` : doc.title} — ${c.section}`),
      );

      // Replace any chunks from an earlier, interrupted attempt at these pages.
      const pageNums = pages.map((p) => p.pageNumber);
      const { error: delError } = await db
        .from("document_chunks")
        .delete()
        .eq("document_id", doc.id)
        .in("page_number", pageNums);
      if (delError) throw delError;

      if (chunks.length) {
        const { error: insError } = await db.from("document_chunks").insert(
          chunks.map((c, i) => ({
            document_id: doc.id,
            vehicle_model: vehicleModel,
            page_number: c.pageNumber,
            chunk_index: c.chunkIndex,
            section: c.section,
            content_type: c.contentType,
            content: c.content,
            token_count: c.tokenCount,
            embedding: toPgVector(vectors[i]),
          })),
        );
        if (insError) throw insError;
      }

      next = roundEnd + 1;
      const chunkCount = await countChunks(db, doc.id);
      await update({ pages_processed: roundEnd, chunk_count: chunkCount, attempts: 0 });
    }

    // Done. Back-fill the model onto chunks in case it was detected late.
    if (vehicleModel) {
      await db.from("document_chunks").update({ vehicle_model: vehicleModel }).eq("document_id", doc.id).is("vehicle_model", null);
    }
    const chunkCount = await countChunks(db, doc.id);
    if (chunkCount === 0) {
      throw new PermanentError("No readable text was found in this PDF.");
    }
    await update({
      status: "ready",
      status_message: null,
      lease_until: null,
      processed_at: new Date().toISOString(),
      chunk_count: chunkCount,
      attempts: 0,
    });
    return { state: "ready" };
  } catch (error) {
    const permanent = error instanceof PermanentError || error instanceof GeminiConfigError;
    const attempts = doc.attempts + 1;
    const message = permanent ? error.message : friendlyError(error);
    console.error(`[process] ${doc.id} attempt ${attempts}:`, error);

    if (permanent || attempts >= MAX_ATTEMPTS) {
      await update({ status: "failed", status_message: message, lease_until: null, attempts });
      return { state: "failed", message };
    }
    await update({ status_message: `Retrying after an error: ${message}`, lease_until: null, attempts });
    return { state: "continue" };
  }
}

class PermanentError extends Error {}

function friendlyError(error: unknown): string {
  const msg = error instanceof Error ? error.message : String(error);
  if (/Invalid server environment/.test(msg)) return "Server is missing an API key (see .env.example).";
  if (/429|RESOURCE_EXHAUSTED|rate/i.test(msg)) return "Gemini rate limit reached; will retry.";
  if (/Embedding/i.test(msg)) return "The embedding service failed.";
  return "Processing failed unexpectedly.";
}

async function countChunks(db: ReturnType<typeof createAdminClient>, documentId: string) {
  const { count } = await db
    .from("document_chunks")
    .select("id", { count: "exact", head: true })
    .eq("document_id", documentId);
  return count ?? 0;
}

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

// ── Internal self-trigger ────────────────────────────────────────────────────
// A run that stops early (time budget) calls the process endpoint again for the
// next batch. The call is signed so the endpoint can trust it without a user session.

export function signDocumentId(documentId: string): string {
  return createHmac("sha256", supabaseServerEnv().secret).update(`process:${documentId}`).digest("hex");
}

export function verifyDocumentSignature(documentId: string, signature: string | null): boolean {
  if (!signature) return false;
  const expected = Buffer.from(signDocumentId(documentId));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export async function triggerProcessing(origin: string, documentId: string) {
  try {
    await fetch(`${origin}/api/documents/${documentId}/process`, {
      method: "POST",
      headers: { "x-internal-signature": signDocumentId(documentId) },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    // The documents page re-kicks stalled documents, so this is recoverable.
    console.warn(`[process] could not schedule next run for ${documentId}:`, (error as Error).message);
  }
}
