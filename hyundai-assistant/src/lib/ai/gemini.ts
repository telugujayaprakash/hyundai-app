import "server-only";
import { ApiError, GoogleGenAI, type GenerateContentParameters, type GenerateContentResponse } from "@google/genai";
import { serverEnv } from "@/lib/env";

let client: GoogleGenAI | null = null;

export function gemini(): GoogleGenAI {
  // 90-second cap per HTTP call so a hung request can't stall brochure processing.
  client ??= new GoogleGenAI({ apiKey: serverEnv().GEMINI_API_KEY, httpOptions: { timeout: 90_000 } });
  return client;
}

export const geminiModel = () => serverEnv().GEMINI_MODEL;
export const embeddingModel = () => serverEnv().GEMINI_EMBEDDING_MODEL;

/**
 * Models that recently failed are skipped for a while, so later requests go straight to a
 * model that works instead of waiting on the same overloaded one every time. In-memory, per
 * server instance — good enough, since a cold instance simply re-discovers the healthy model.
 */
const cooldownUntil = new Map<string, number>();
const OVERLOAD_COOLDOWN_MS = 2 * 60_000;
const QUOTA_COOLDOWN_MS = 60 * 60_000;

function coolDown(model: string, ms: number) {
  cooldownUntil.set(model, Date.now() + ms);
  console.warn(`[gemini] skipping ${model} for ${Math.round(ms / 60_000)} min`);
}

/** Primary model first, then fallbacks — minus any cooling down (unless all are). */
export function generationModels(): string[] {
  const env = serverEnv();
  const fallbacks = env.GEMINI_FALLBACK_MODELS.split(",").map((m) => m.trim()).filter(Boolean);
  const all = [...new Set([env.GEMINI_MODEL, ...fallbacks])];
  const now = Date.now();
  const healthy = all.filter((m) => (cooldownUntil.get(m) ?? 0) <= now);
  return healthy.length ? healthy : all;
}

/** Records why a model failed so the next request can skip it. */
function noteFailure(model: string, error: unknown) {
  if (error instanceof GeminiDailyQuotaError) coolDown(model, QUOTA_COOLDOWN_MS);
  else if (error instanceof GeminiOverloadedError) coolDown(model, OVERLOAD_COOLDOWN_MS);
}

/** How long to wait for a streamed answer to start before trying the next model. */
const FIRST_TOKEN_TIMEOUT_MS = 25_000;

/** Thrown for problems that retrying won't fix (bad key, model not found, quota exhausted for the day). */
export class GeminiConfigError extends Error {}

/** The model is overloaded ("high demand") — worth switching to a fallback model. */
class GeminiOverloadedError extends Error {}

/** This model's daily quota is used up. Quotas are per model, so another model may still work. */
class GeminiDailyQuotaError extends Error {}

const statusOf = (error: unknown) => (error instanceof ApiError ? error.status : undefined);

/**
 * Retries rate limits (429) and transient server errors with exponential backoff.
 * The free tier has low per-minute limits, so waits can be up to ~a minute.
 */
export async function withGeminiRetry<T>(
  fn: () => Promise<T>,
  label: string,
  { attempts = 6, overloadAttempts = attempts }: { attempts?: number; overloadAttempts?: number } = {},
): Promise<T> {
  let lastError: unknown;
  let overloads = 0;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      // Already classified (e.g. first-token timeout) — let the caller switch models.
      if (error instanceof GeminiOverloadedError || error instanceof GeminiDailyQuotaError) throw error;
      lastError = error;
      const status = statusOf(error);
      const message = error instanceof Error ? error.message : String(error);

      if (status === 400 && /api key|API_KEY/i.test(message)) {
        throw new GeminiConfigError("The Gemini API key is invalid.");
      }
      if (status === 401 || status === 403) throw new GeminiConfigError("The Gemini API key was rejected.");
      if (status === 404) throw new GeminiConfigError(`Gemini model not found (${label}). Check GEMINI_MODEL.`);
      if (status === 429 && /per day|PerDay|daily/i.test(message)) {
        throw new GeminiDailyQuotaError(`Daily quota used up (${label})`);
      }
      // "High demand" (503) and hung requests (timeout) both mean: try another model.
      const timedOut = status === undefined && /timeout|timed out|abort/i.test(`${(error as Error)?.name} ${message}`);
      if (timedOut && overloadAttempts < attempts) {
        throw new GeminiOverloadedError(`Gemini timed out (${label})`);
      }
      if (status === 503 && ++overloads >= overloadAttempts) {
        throw new GeminiOverloadedError(`Gemini is overloaded (${label})`);
      }

      const retryable = status === undefined || status === 408 || status === 429 || status >= 500;
      if (!retryable || attempt === attempts - 1) break;

      const retryDelay = Number(/retry in ([\d.]+)s/i.exec(message)?.[1]);
      const waitMs =
        Number.isFinite(retryDelay) && retryDelay > 0
          ? retryDelay * 1000 + 500
          : Math.min(60_000, 2000 * 2 ** attempt) + Math.random() * 500;
      console.warn(`[gemini] ${label} failed (${status ?? "network"}); retrying in ${Math.round(waitMs / 1000)}s`);
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
  throw lastError;
}

/**
 * Streaming generateContent with the same fallback chain. A model is only abandoned
 * before it has produced any text; once tokens are flowing, errors propagate.
 */
export async function* streamWithFallback(
  params: Omit<GenerateContentParameters, "model">,
  label: string,
): AsyncGenerator<{ text: string; model: string }> {
  const models = generationModels();
  let lastError: unknown;
  let quotaExhausted = 0;
  for (const [i, model] of models.entries()) {
    let stream: AsyncGenerator<GenerateContentResponse>;
    let first: IteratorResult<GenerateContentResponse>;
    try {
      // Opening the stream and reading the first chunk is where overload/quota errors surface.
      ({ stream, first } = await withGeminiRetry(
        async () => {
          // A hung model (no first token within the limit) counts as overloaded.
          const abort = new AbortController();
          let timer: ReturnType<typeof setTimeout> | undefined;
          try {
            const opened = (async () => {
              const s = await gemini().models.generateContentStream({
                ...params,
                model,
                config: { ...params.config, abortSignal: abort.signal },
              });
              return { stream: s, first: await s.next() };
            })();
            const timeout = new Promise<never>((_, reject) => {
              timer = setTimeout(() => {
                abort.abort();
                reject(new GeminiOverloadedError(`No response within ${FIRST_TOKEN_TIMEOUT_MS / 1000}s`));
              }, FIRST_TOKEN_TIMEOUT_MS);
            });
            return await Promise.race([opened, timeout]);
          } finally {
            clearTimeout(timer);
          }
        },
        `${label} · ${model}`,
        { attempts: 3, overloadAttempts: i < models.length - 1 ? 1 : 3 },
      ));
    } catch (error) {
      if (error instanceof GeminiConfigError && !/model not found/.test(error.message)) throw error;
      noteFailure(model, error);
      if (error instanceof GeminiDailyQuotaError) quotaExhausted++;
      lastError = error;
      if (i < models.length - 1) console.warn(`[gemini] ${label}: switching from ${model} to ${models[i + 1]}`);
      continue;
    }

    if (!first.done && first.value.text) yield { text: first.value.text, model };
    for await (const chunk of stream) {
      if (chunk.text) yield { text: chunk.text, model };
    }
    return;
  }
  if (quotaExhausted === models.length) {
    throw new GeminiConfigError(
      "The Gemini free-tier daily quota is used up on every configured model. It resets at midnight Pacific time.",
    );
  }
  throw lastError;
}

/**
 * generateContent with retries, falling back to the next model when one is overloaded
 * or keeps failing transiently. Config errors (bad key, daily quota) stop immediately.
 */
export async function generateWithFallback(
  params: Omit<GenerateContentParameters, "model">,
  label: string,
): Promise<GenerateContentResponse & { modelUsed: string }> {
  const models = generationModels();
  let lastError: unknown;
  let quotaExhausted = 0;
  for (const [i, model] of models.entries()) {
    try {
      const response = await withGeminiRetry(
        () => gemini().models.generateContent({ ...params, model }),
        `${label} · ${model}`,
        // On the primary, give up on "overloaded" quickly so a fallback can take over.
        { attempts: 4, overloadAttempts: i < models.length - 1 ? 2 : 4 },
      );
      return Object.assign(response, { modelUsed: model });
    } catch (error) {
      if (error instanceof GeminiConfigError && !/model not found/.test(error.message)) throw error;
      noteFailure(model, error);
      if (error instanceof GeminiDailyQuotaError) quotaExhausted++;
      lastError = error;
      if (i < models.length - 1) console.warn(`[gemini] ${label}: switching from ${model} to ${models[i + 1]}`);
    }
  }
  if (quotaExhausted === models.length) {
    throw new GeminiConfigError(
      "The Gemini free-tier daily quota is used up on every configured model. It resets at midnight Pacific time — or enable billing on your Google AI Studio project.",
    );
  }
  throw lastError;
}
