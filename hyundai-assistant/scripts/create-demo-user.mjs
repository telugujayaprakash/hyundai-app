// Creates (or resets) a pre-confirmed demo account for reviewers.
// Usage: npm run demo:user
// Reads NEXT_PUBLIC_DEMO_EMAIL / NEXT_PUBLIC_DEMO_PASSWORD from .env.local; if they're
// missing, generates them and appends them to .env.local. Never prints the password.
import { appendFileSync, existsSync } from "node:fs";
import { randomBytes } from "node:crypto";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
const secret = process.env.SUPABASE_SECRET_KEY;
if (!url || !secret) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local first.");
  process.exit(1);
}

let email = process.env.NEXT_PUBLIC_DEMO_EMAIL;
let password = process.env.NEXT_PUBLIC_DEMO_PASSWORD;
if (!email || !password) {
  email = email || "demo@hyundai-assistant.app";
  password = password || `Demo-${randomBytes(9).toString("base64url")}1`;
  appendFileSync(
    ".env.local",
    `\n# Demo account shown on the sign-in page ("Use demo account").\nNEXT_PUBLIC_DEMO_EMAIL=${email}\nNEXT_PUBLIC_DEMO_PASSWORD=${password}\n`,
  );
  console.log("• Added NEXT_PUBLIC_DEMO_EMAIL / NEXT_PUBLIC_DEMO_PASSWORD to .env.local");
}

const admin = (path, init = {}) =>
  fetch(`${url}/auth/v1/admin${path}`, {
    ...init,
    headers: { apikey: secret, Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
  });

// Find an existing user with this email.
let existing = null;
for (let page = 1; page <= 20 && !existing; page++) {
  const res = await admin(`/users?page=${page}&per_page=100`);
  const body = await res.json();
  const users = body.users ?? [];
  existing = users.find((u) => u.email?.toLowerCase() === email.toLowerCase()) ?? null;
  if (users.length < 100) break;
}

const res = existing
  ? await admin(`/users/${existing.id}`, {
      method: "PUT",
      body: JSON.stringify({ password, email_confirm: true }),
    })
  : await admin(`/users`, {
      method: "POST",
      body: JSON.stringify({ email, password, email_confirm: true }),
    });

if (!res.ok) {
  console.error(`✗ Failed (HTTP ${res.status}):`, (await res.text()).slice(0, 300));
  process.exit(1);
}
console.log(`✓ Demo account ${existing ? "updated" : "created"}: ${email} (confirmed; password in .env.local)`);
