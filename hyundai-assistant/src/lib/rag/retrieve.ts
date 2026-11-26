import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { embed, toPgVector } from "@/lib/ai/embeddings";
import { findVehicleModels } from "@/lib/vehicles";

export type Intent = "compare" | "recommend" | "variants" | "features" | "general";

export type RetrievedChunk = {
  id: number;
  document_id: string;
  document_title: string;
  vehicle_model: string | null;
  page_number: number;
  section: string | null;
  content_type: string;
  content: string;
  similarity: number;
  score: number;
};

export type LibraryEntry = { vehicle_model: string | null; title: string };

export type RetrievalResult = {
  intent: Intent;
  models: string[];          // models the question is about (after follow-up resolution)
  missingModels: string[];   // asked about, but no ready brochure in the library
  chunks: RetrievedChunk[];
};

/** Aspects every comparison/recommendation should cover (from the assignment brief). */
const ASPECTS = [
  "engine, transmission, power, torque and fuel efficiency",
  "safety features, airbags, ADAS, ESC and crash rating",
  "comfort and convenience features, seats, climate control, sunroof",
  "technology, infotainment screen, connectivity, instrument cluster, audio",
  "dimensions, wheelbase, ground clearance, boot space and wheels",
];

const MAX_CHUNKS = 48;

export function detectIntent(text: string, modelCount: number): Intent {
  const t = text.toLowerCase();
  if (/\b(recommend|suggest|should i|which (one|car|model|is better)|best (for|option|choice)|suitable|budget|my needs|right for me)\b/.test(t))
    return "recommend";
  if (/\b(variant|variants|trim|trims|grade|grades)\b/.test(t)) return "variants";
  if (modelCount >= 2 || /\b(vs\.?|versus|compare|comparison|difference|differ|better)\b/.test(t)) return "compare";
  if (/\b(feature|features|highlight|highlights|spec|specs|specification|specifications|tell me about|overview)\b/.test(t))
    return "features";
  return "general";
}

/**
 * Plans and runs retrieval for one question.
 *  - Finds which models are being asked about (falling back to recent turns for follow-ups).
 *  - For comparisons / recommendations / feature lists, searches each model separately and
 *    per aspect, so every car gets balanced evidence instead of the top-k all coming from one.
 *  - All query embeddings are computed in ONE embedding request (keeps free-tier usage low).
 */
export async function retrieve(
  supabase: SupabaseClient,
  question: string,
  recentUserMessages: string[],
  library: LibraryEntry[],
): Promise<RetrievalResult> {
  const available = [...new Set(library.map((d) => d.vehicle_model).filter((m): m is string => !!m))];

  let models: string[] = findVehicleModels(question);
  const explicit = models.length > 0;
  if (!explicit) {
    // Follow-up like "what about its safety?" — reuse models from the last couple of turns.
    for (const prev of [...recentUserMessages].reverse()) {
      models = findVehicleModels(prev);
      if (models.length) break;
    }
  }

  const intent = detectIntent(question, models.length);
  // A recommendation with no named models considers the whole library.
  if (intent === "recommend" && models.length === 0) models = available.slice(0, 6);

  const missingModels = models.filter((m) => !available.includes(m));
  const searchModels: (string | null)[] = models.filter((m) => available.includes(m));
  // Asked only about models we have no brochure for: nothing to retrieve.
  if (models.length > 0 && searchModels.length === 0) return { intent, models, missingModels, chunks: [] };
  if (searchModels.length === 0) searchModels.push(null); // no model named — search everything

  const mainText = explicit || models.length === 0 ? question : `${models.join(" and ")}: ${question}`;
  const useAspects = intent !== "general";
  const aspects = intent === "variants" ? [...ASPECTS, "variant-wise feature list and trim levels"] : ASPECTS;

  type Search = { text: string; model: string | null; k: number };
  const searches: Search[] = [];
  const mainK = searchModels.length > 1 ? 6 : intent === "general" ? 10 : 8;
  for (const model of searchModels) {
    searches.push({ text: mainText, model, k: mainK });
    if (useAspects) {
      for (const aspect of aspects) {
        searches.push({ text: model ? `Hyundai ${model} ${aspect}` : aspect, model, k: searchModels.length > 2 ? 2 : 3 });
      }
    }
  }

  // Dedupe identical query texts before embedding.
  const uniqueTexts = [...new Set(searches.map((s) => s.text))];
  const vectors = await embed(uniqueTexts, "query");
  const vectorFor = new Map(uniqueTexts.map((t, i) => [t, toPgVector(vectors[i])]));

  const results = await Promise.all(
    searches.map(async (s) => {
      const { data, error } = await supabase.rpc("match_document_chunks", {
        query_embedding: vectorFor.get(s.text),
        query_text: s.text,
        match_count: s.k,
        filter_models: s.model ? [s.model] : null,
      });
      if (error) throw error;
      return (data ?? []) as RetrievedChunk[];
    }),
  );

  // Merge: keep each chunk once, with its best score; main-query hits first.
  const byId = new Map<number, RetrievedChunk>();
  for (const list of results) {
    for (const c of list) {
      const prev = byId.get(c.id);
      if (!prev || c.score > prev.score) byId.set(c.id, c);
    }
  }
  const ranked = [...byId.values()].sort((a, b) => b.score - a.score).slice(0, MAX_CHUNKS);

  // Present grouped by model, then in page order — easier for the model to compare.
  const order = new Map(searchModels.map((m, i) => [m, i]));
  ranked.sort(
    (a, b) =>
      (order.get(a.vehicle_model) ?? 99) - (order.get(b.vehicle_model) ?? 99) ||
      a.document_title.localeCompare(b.document_title) ||
      a.page_number - b.page_number,
  );

  return { intent, models, missingModels, chunks: ranked };
}
