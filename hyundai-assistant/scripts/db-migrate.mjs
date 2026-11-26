// Applies every SQL file in supabase/migrations that hasn't been applied yet.
// Usage: npm run db:migrate   (reads SUPABASE_DB_URL from .env.local)
//
// Each file runs in its own transaction and is recorded in
// supabase_migrations.schema_migrations — the same table the Supabase CLI uses,
// so the CLI and this script agree on what has been applied.
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const url = process.env.SUPABASE_DB_URL;
if (!url) {
  console.error(
    "SUPABASE_DB_URL is not set.\n" +
      "Supabase dashboard → Connect → Session pooler → copy the URI, put your database password in it,\n" +
      "and add it to .env.local as SUPABASE_DB_URL=...",
  );
  process.exit(1);
}

if (!/^postgres(ql)?:\/\//.test(url)) {
  console.error(
    "SUPABASE_DB_URL must be a Postgres connection string starting with postgresql://\n" +
      "(it looks like the API URL was pasted instead). Use Dashboard → Connect → Session pooler → URI.",
  );
  process.exit(1);
}

const dir = join(process.cwd(), "supabase", "migrations");
const files = readdirSync(dir).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();

// If SUPABASE_DB_PASSWORD is set it overrides the password in the URI, so passwords
// with special characters (@ # / ?) work without URL-encoding.
const parsed = new URL(url);
const client = new pg.Client({
  host: parsed.hostname,
  port: Number(parsed.port || 5432),
  user: decodeURIComponent(parsed.username),
  database: parsed.pathname.slice(1) || "postgres",
  password: process.env.SUPABASE_DB_PASSWORD || decodeURIComponent(parsed.password),
  ssl: { rejectUnauthorized: false },
});
await client.connect();

try {
  await client.query(`
    create schema if not exists supabase_migrations;
    create table if not exists supabase_migrations.schema_migrations (
      version text primary key,
      statements text[],
      name text
    );
  `);

  const { rows } = await client.query("select version from supabase_migrations.schema_migrations");
  const applied = new Set(rows.map((r) => r.version));

  let count = 0;
  for (const file of files) {
    const [version, ...rest] = file.replace(/\.sql$/, "").split("_");
    if (applied.has(version)) {
      console.log(`• skip   ${file} (already applied)`);
      continue;
    }
    const sql = readFileSync(join(dir, file), "utf8");
    try {
      await client.query("begin");
      await client.query(sql);
      await client.query(
        "insert into supabase_migrations.schema_migrations (version, statements, name) values ($1, $2, $3)",
        [version, [sql], rest.join("_")],
      );
      await client.query("commit");
      console.log(`✓ apply  ${file}`);
      count++;
    } catch (err) {
      await client.query("rollback");
      console.error(`✗ failed ${file}: ${err.message}`);
      process.exitCode = 1;
      break;
    }
  }

  // Ask PostgREST to pick up the new tables and functions immediately.
  await client.query("notify pgrst, 'reload schema'");
  console.log(count ? `Done — ${count} migration(s) applied.` : "Database is up to date.");
} finally {
  await client.end();
}
