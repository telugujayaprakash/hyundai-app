import "server-only";
import { embeddingModel, gemini, withGeminiRetry } from "./gemini";

/** Must match the vector(1024) column in document_chunks. */
export const EMBEDDING_DIMENSIONS = 1024;

type InputType = "document" | "query";

const BATCH_SIZE = 50;

/**
 * Embeds texts with Gemini.
 *  - gemini-embedding-2 marks the role of each text with a prefix
 *    ("title: … | text: …" for documents, "task: search result | query: …" for queries).
 *  - gemini-embedding-001 uses the taskType parameter instead.
 * Vectors are truncated to 1024 dimensions and re-normalised to unit length.
 */
export async function embed(
  texts: string[],
  inputType: InputType,
  titles?: (string | null)[],
): Promise<number[][]> {
  if (texts.length === 0) return [];
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    out.push(...(await embedBatch(texts.slice(i, i + BATCH_SIZE), inputType, titles?.slice(i, i + BATCH_SIZE))));
  }
  return out;
}

export async function embedQuery(text: string): Promise<number[]> {
  const [v] = await embed([text], "query");
  return v;
}

async function embedBatch(texts: string[], inputType: InputType, titles?: (string | null)[]): Promise<number[][]> {
  const model = embeddingModel();
  const legacy = model.startsWith("gemini-embedding-001");

  const prefixed = legacy
    ? texts
    : texts.map((t, i) =>
        inputType === "query" ? `task: search result | query: ${t}` : `title: ${titles?.[i] || "none"} | text: ${t}`,
      );
  // One Content per text. A plain string[] is merged into a single input by
  // gemini-embedding-2 and comes back as ONE vector.
  const contents = prefixed.map((text) => ({ parts: [{ text }] }));

  const res = await withGeminiRetry(
    () =>
      gemini().models.embedContent({
        model,
        contents,
        config: {
          outputDimensionality: EMBEDDING_DIMENSIONS,
          ...(legacy ? { taskType: inputType === "query" ? "RETRIEVAL_QUERY" : "RETRIEVAL_DOCUMENT" } : {}),
        },
      }),
    "embedding",
  );

  const vectors = (res.embeddings ?? []).map((e) => normalize(e.values ?? []));
  if (vectors.length !== texts.length || vectors.some((v) => v.length !== EMBEDDING_DIMENSIONS)) {
    throw new Error(`Embedding service returned an unexpected shape (${vectors.length}/${texts.length})`);
  }
  return vectors;
}

/** Truncated Matryoshka embeddings should be re-normalised before cosine search. */
function normalize(v: number[]): number[] {
  const norm = Math.hypot(...v) || 1;
  return v.map((x) => x / norm);
}

/** pgvector literal accepted by PostgREST. */
export const toPgVector = (v: number[]) => `[${v.join(",")}]`;
