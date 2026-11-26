-- Processing bookkeeping for the brochure pipeline.
--   lease_until : a worker holds the document until this time; a second trigger
--                 while the lease is live is a no-op (prevents double processing).
--                 An expired lease means the worker died, so anyone may resume.
--   attempts    : consecutive failed batches; the document is marked 'failed' at 3.
alter table public.documents
  add column lease_until timestamptz,
  add column attempts    int not null default 0 check (attempts >= 0);

-- Users may not tamper with pipeline-owned columns through the Data API.
-- The processor uses the secret key (service_role), which keeps full access.
revoke update on public.documents from authenticated;
grant update (title, vehicle_model) on public.documents to authenticated;
