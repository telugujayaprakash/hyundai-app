import "server-only";
import { z } from "zod";

/**
 * Server-side environment, validated lazily on first use so that `next build`
 * succeeds without secrets and a missing key fails loudly at the call site.
 */
const serverEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
  SUPABASE_SECRET_KEY: z.string().min(1),
  GEMINI_API_KEY: z
    .string()
    .min(1, { error: "GEMINI_API_KEY is required (create one at aistudio.google.com/apikey)" }),
  /** Reads brochure pages and answers chat questions. */
  GEMINI_MODEL: z.string().min(1).default("gemini-3.8-flash"),
  /** Comma-separated models to try when the primary is overloaded. */
  GEMINI_FALLBACK_MODELS: z
    .string()
    .default("gemini-3.6-flash,gemini-3.5-flash,gemini-3.5-flash-lite,gemini-3.1-flash-lite"),
  /** Brochure pages sent per page-reading request (fewer requests = less free-tier quota used). */
  GEMINI_PAGES_PER_CALL: z.coerce.number().int().min(1).max(10).default(5),
  /** Embeds passages and queries (vectors are truncated to 1024 dimensions). */
  GEMINI_EMBEDDING_MODEL: z.string().min(1).default("gemini-embedding-2"),
  /** Parallel page-reading calls. Keep low on the free tier to stay under rate limits. */
  GEMINI_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(2),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

/** Just the Supabase settings — for code that must work even when AI keys are missing. */
export function supabaseServerEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secret) {
    throw new Error("Invalid server environment: NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY are required.");
  }
  return { url, secret };
}

let cached: ServerEnv | null = null;

export function serverEnv(): ServerEnv {
  if (cached) return cached;
  const parsed = serverEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join(".") || "env"}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid server environment:\n${issues}\nSee .env.example.`);
  }
  cached = parsed.data;
  return cached;
}
