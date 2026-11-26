// Verifies the Supabase project matches the migration. Never prints key values.
process.loadEnvFile(process.argv[2] ?? ".env.local");
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, "");
const PUB = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const SECRET = process.env.SUPABASE_SECRET_KEY;

const call = async (path, key, init = {}) => {
  const res = await fetch(`${URL_}${path}`, {
    ...init,
    headers: { apikey: key, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  let body = null;
  try { body = await res.json(); } catch {}
  return { status: res.status, body };
};
const ok = (cond, msg, extra = "") => console.log(`${cond ? "✓" : "✗"} ${msg}${extra ? "  — " + extra : ""}`);

// 1. Keys belong to this project
let r = await call("/auth/v1/settings", PUB);
ok(r.status === 200, "Publishable key accepted by Auth", `HTTP ${r.status}`);
if (r.status === 200) {
  ok(r.body?.external?.email === true, "Email sign-in enabled");
  // Informational only: the app creates accounts already confirmed, so this setting doesn't matter.
  console.log(`ℹ Dashboard "Confirm email" is ${r.body?.mailer_autoconfirm ? "off" : "on"} (not needed — sign-up confirms accounts itself)`);
  ok(r.body?.disable_signup === false, "Sign-ups allowed");
}

// 2. Tables exist (secret key bypasses RLS)
for (const t of ["documents", "document_chunks", "conversations", "messages"]) {
  r = await call(`/rest/v1/${t}?select=*&limit=1`, SECRET);
  ok(r.status === 200, `Table public.${t}`, r.status === 200 ? "" : `HTTP ${r.status} ${JSON.stringify(r.body)?.slice(0, 160)}`);
}

// 3. Signed-out (publishable key only) access is blocked
r = await call(`/rest/v1/documents?select=id&limit=1`, PUB);
ok(r.status === 401 || r.status === 403 || (r.status === 200 && Array.isArray(r.body) && r.body.length === 0),
  "Signed-out visitors cannot read documents", `HTTP ${r.status}`);

// 4. Search function exists and runs
const zero = Array.from({ length: 1024 }, () => 0.001);
r = await call(`/rest/v1/rpc/match_document_chunks`, SECRET, {
  method: "POST",
  body: JSON.stringify({ query_embedding: `[${zero.join(",")}]`, query_text: "engine", match_count: 3 }),
});
ok(r.status === 200, "Function match_document_chunks (1024-dim vectors)",
  r.status === 200 ? `${r.body.length} rows (expected 0 for now)` : `HTTP ${r.status} ${JSON.stringify(r.body)?.slice(0, 200)}`);

// 5. Storage bucket
r = await call(`/storage/v1/bucket/brochures`, SECRET, { headers: { Authorization: `Bearer ${SECRET}` } });
ok(r.status === 200, "Storage bucket 'brochures'",
  r.status === 200
    ? `public=${r.body.public}, limit=${r.body.file_size_limit} bytes, types=${r.body.allowed_mime_types}`
    : `HTTP ${r.status} ${JSON.stringify(r.body)?.slice(0, 160)}`);
