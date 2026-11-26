import "server-only";
import { createClient } from "@supabase/supabase-js";
import { supabaseServerEnv } from "@/lib/env";

/**
 * Privileged Supabase client using the secret key. Bypasses RLS.
 * Only for trusted server code (e.g. the brochure processing pipeline) — never import in client code,
 * and always scope queries by user/document id explicitly.
 */
export function createAdminClient() {
  const env = supabaseServerEnv();
  return createClient(env.url, env.secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
