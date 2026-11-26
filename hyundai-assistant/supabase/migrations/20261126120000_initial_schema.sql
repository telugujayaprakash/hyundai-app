-- ════════════════════════════════════════════════════════════════════════════
-- Hyundai Automotive Assistant — initial schema
--
-- Access model
--   • Brochures (documents + chunks) are a SHARED knowledge base: every signed-in
--     user can read them, so any reviewer can chat as soon as they sign up.
--     Only the uploader can edit or delete their own brochure.
--   • Chunks are written only by the server-side processor (secret key, bypasses RLS).
--   • Conversations and messages are PRIVATE to the user who owns them.
--
-- Embeddings are 1024-dimensional: Voyage voyage-3.5 (default size) or
-- OpenAI text-embedding-3-small with `dimensions: 1024`.
-- ════════════════════════════════════════════════════════════════════════════

create extension if not exists vector with schema extensions;

-- ── updated_at helper ────────────────────────────────────────────────────────
create or replace function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ── documents: one row per uploaded brochure ────────────────────────────────
create table public.documents (
  id               uuid primary key default gen_random_uuid(),
  title            text not null check (char_length(title) between 1 and 200),
  file_name        text not null,
  storage_path     text not null unique,
  file_size_bytes  bigint not null check (file_size_bytes > 0),
  vehicle_model    text,                       -- e.g. 'Alcazar', 'Creta'; auto-detected if not given
  status           text not null default 'uploaded'
                     check (status in ('uploaded', 'processing', 'ready', 'failed')),
  status_message   text,                       -- progress note or failure reason
  page_count       int check (page_count >= 0),
  pages_processed  int not null default 0 check (pages_processed >= 0),
  chunk_count      int not null default 0 check (chunk_count >= 0),
  uploaded_by      uuid references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  processed_at     timestamptz
);

create index documents_uploaded_by_idx on public.documents (uploaded_by);
create index documents_created_at_idx on public.documents (created_at desc);
create index documents_status_idx on public.documents (status);

create trigger documents_set_updated_at
  before update on public.documents
  for each row execute function public.set_updated_at();

-- ── document_chunks: retrievable passages with embeddings ───────────────────
create table public.document_chunks (
  id             bigint generated always as identity primary key,
  document_id    uuid not null references public.documents (id) on delete cascade,
  vehicle_model  text,                         -- copied from the document for fast filtering
  page_number    int not null check (page_number >= 1),
  chunk_index    int not null check (chunk_index >= 0),
  section        text,                         -- e.g. 'Safety', 'Specifications', 'Variants'
  content_type   text not null default 'text'
                   check (content_type in ('text', 'table', 'spec')),
  content        text not null check (char_length(content) > 0),
  token_count    int,
  embedding      extensions.vector(1024) not null,
  fts            tsvector generated always as (to_tsvector('english', content)) stored,
  created_at     timestamptz not null default now(),
  unique (document_id, page_number, chunk_index)
);

-- Semantic search (cosine distance).
create index document_chunks_embedding_idx
  on public.document_chunks using hnsw (embedding extensions.vector_cosine_ops);
-- Keyword search (model codes, numbers like "1.5 l", "6 airbags").
create index document_chunks_fts_idx on public.document_chunks using gin (fts);
-- Model filter for per-vehicle retrieval in comparisons.
create index document_chunks_vehicle_model_idx on public.document_chunks (vehicle_model);
-- (document_id, ...) is already covered by the unique constraint's index.

-- ── conversations & messages: private chat history ──────────────────────────
create table public.conversations (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  title       text not null default 'New conversation',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index conversations_user_updated_idx on public.conversations (user_id, updated_at desc);

create trigger conversations_set_updated_at
  before update on public.conversations
  for each row execute function public.set_updated_at();

create table public.messages (
  id               uuid primary key default gen_random_uuid(),
  conversation_id  uuid not null references public.conversations (id) on delete cascade,
  user_id          uuid not null references auth.users (id) on delete cascade,
  role             text not null check (role in ('user', 'assistant')),
  content          text not null,
  sources          jsonb not null default '[]'::jsonb,  -- [{document_id, title, vehicle_model, page}]
  created_at       timestamptz not null default now()
);

create index messages_conversation_created_idx on public.messages (conversation_id, created_at);
create index messages_user_id_idx on public.messages (user_id);

-- ════════════════════════════════════════════════════════════════════════════
-- Row Level Security
-- ════════════════════════════════════════════════════════════════════════════
alter table public.documents       enable row level security;
alter table public.document_chunks enable row level security;
alter table public.conversations   enable row level security;
alter table public.messages        enable row level security;

-- documents: shared read, owner-only writes.
create policy "Signed-in users can read all brochures"
  on public.documents for select to authenticated
  using (true);

create policy "Users can add brochures as themselves"
  on public.documents for insert to authenticated
  with check ((select auth.uid()) = uploaded_by);

create policy "Users can update their own brochures"
  on public.documents for update to authenticated
  using ((select auth.uid()) = uploaded_by)
  with check ((select auth.uid()) = uploaded_by);

create policy "Users can delete their own brochures"
  on public.documents for delete to authenticated
  using ((select auth.uid()) = uploaded_by);

-- document_chunks: shared read only. No insert/update/delete policies:
-- only the server processor (secret key) writes chunks.
create policy "Signed-in users can read brochure chunks"
  on public.document_chunks for select to authenticated
  using (true);

-- conversations: owner only.
create policy "Users can read their conversations"
  on public.conversations for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can create their conversations"
  on public.conversations for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can rename their conversations"
  on public.conversations for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users can delete their conversations"
  on public.conversations for delete to authenticated
  using ((select auth.uid()) = user_id);

-- messages: owner only, and only inside a conversation they own.
create policy "Users can read their messages"
  on public.messages for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can add messages to their conversations"
  on public.messages for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_id and c.user_id = (select auth.uid())
    )
  );

create policy "Users can delete their messages"
  on public.messages for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Explicit grants: newer projects may not expose new tables to the Data API by default.
-- RLS above still decides which rows each user sees. No access for anon.
revoke all on public.documents, public.document_chunks, public.conversations, public.messages from anon;
grant select, insert, update, delete on public.documents       to authenticated;
grant select                         on public.document_chunks to authenticated;
grant select, insert, update, delete on public.conversations   to authenticated;
grant select, insert, delete         on public.messages        to authenticated;
grant all on public.documents, public.document_chunks, public.conversations, public.messages to service_role;

-- ════════════════════════════════════════════════════════════════════════════
-- Hybrid retrieval: semantic (pgvector) + keyword (full-text), fused with
-- Reciprocal Rank Fusion. SECURITY INVOKER, so the caller's RLS applies.
-- Pass filter_models (e.g. '{Alcazar}') to retrieve from one vehicle at a time,
-- which is how comparisons get balanced evidence for each car.
-- ════════════════════════════════════════════════════════════════════════════
create or replace function public.match_document_chunks(
  query_embedding   extensions.vector(1024),
  query_text        text,
  match_count       int     default 8,
  filter_models     text[]  default null,
  semantic_weight   float   default 1.0,
  full_text_weight  float   default 1.0,
  rrf_k             int     default 50
)
returns table (
  id              bigint,
  document_id     uuid,
  document_title  text,
  vehicle_model   text,
  page_number     int,
  section         text,
  content_type    text,
  content         text,
  similarity      float,
  score           float
)
language sql
stable
security invoker
set search_path = ''
as $$
  with semantic as (
    select
      c.id,
      row_number() over (order by c.embedding operator(extensions.<=>) query_embedding) as rank_ix,
      1 - (c.embedding operator(extensions.<=>) query_embedding) as similarity
    from public.document_chunks c
    where filter_models is null or c.vehicle_model = any (filter_models)
    order by c.embedding operator(extensions.<=>) query_embedding
    limit least(match_count, 30) * 4
  ),
  full_text as (
    select
      c.id,
      row_number() over (
        order by ts_rank_cd(c.fts, websearch_to_tsquery('english', query_text)) desc
      ) as rank_ix
    from public.document_chunks c
    where c.fts @@ websearch_to_tsquery('english', query_text)
      and (filter_models is null or c.vehicle_model = any (filter_models))
    limit least(match_count, 30) * 4
  )
  select
    c.id,
    c.document_id,
    d.title,
    c.vehicle_model,
    c.page_number,
    c.section,
    c.content_type,
    c.content,
    coalesce(s.similarity, 0)::float,
    (
      coalesce(1.0 / (rrf_k + s.rank_ix), 0.0) * semantic_weight
      + coalesce(1.0 / (rrf_k + f.rank_ix), 0.0) * full_text_weight
    )::float as score
  from semantic s
  full outer join full_text f on f.id = s.id
  join public.document_chunks c on c.id = coalesce(s.id, f.id)
  join public.documents d on d.id = c.document_id
  where d.status = 'ready'
  order by score desc
  limit least(match_count, 30);
$$;

revoke execute on function public.match_document_chunks from public, anon;
grant execute on function public.match_document_chunks to authenticated, service_role;

-- ════════════════════════════════════════════════════════════════════════════
-- Storage: private bucket for brochure PDFs.
-- Files live at  <uploader-user-id>/<document-id>.pdf
-- The browser uploads directly here (bypassing Vercel's request size limit).
-- ════════════════════════════════════════════════════════════════════════════
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('brochures', 'brochures', false, 52428800, array['application/pdf'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy "Signed-in users can read brochure files"
  on storage.objects for select to authenticated
  using (bucket_id = 'brochures');

create policy "Users can upload brochures into their own folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'brochures'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "Users can delete brochure files in their own folder"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'brochures'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
