-- ============================================================
-- ARCHIVE — Supabase schema v2
-- Adds: auth-scoped rows, slugs for clean URLs, and item_logs
-- for dated per-episode / per-page / per-visit thoughts.
-- Run in the Supabase SQL editor. Safe to run on a fresh project.
-- ============================================================

create extension if not exists "uuid-ossp";

create table if not exists items (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid not null references auth.users default auth.uid(),
  category text not null,                 -- movies | tv-shows | books | ... (see config.js)
  slug text not null,                     -- url-safe, generated from title, unique per user+category
  title text not null,
  poster_url text,                        -- fetched via /api/fetch-metadata
  year text,
  metadata jsonb default '{}',            -- raw fetched metadata (description, creators, etc.)
  status text not null,                   -- meaning depends on category archetype, see config.js
  source_url text,                        -- for YouTube / podcasts / articles
  started_at date,
  scheduled_for date,
  finished_at date,
  rating numeric,
  tags text[] default '{}',
  added_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, category, slug)
);

create index if not exists items_category_idx on items (category);
create index if not exists items_status_idx on items (status);
create index if not exists items_user_idx on items (user_id);

-- Dated log entries: per-episode thoughts (TV/Anime), per-page notes (Books/Manga),
-- or just a running thread of thoughts on anything.
create table if not exists item_logs (
  id uuid primary key default uuid_generate_v4(),
  item_id uuid not null references items(id) on delete cascade,
  user_id uuid not null references auth.users default auth.uid(),
  note text not null,
  log_date date not null default current_date,
  episode_no integer,
  page_no integer,
  created_at timestamptz not null default now()
);

create index if not exists logs_item_idx on item_logs (item_id);

-- ---------- Row Level Security: every row belongs to exactly one user ----------
alter table items enable row level security;
alter table item_logs enable row level security;

create policy "own items only" on items
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "own logs only" on item_logs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ---------- keep updated_at fresh ----------
create or replace function set_updated_at() returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists items_updated_at on items;
create trigger items_updated_at before update on items
  for each row execute function set_updated_at();

-- ============================================================
-- Storage policies for the "posters" bucket
-- Create the bucket first in the Supabase dashboard (Storage -> New
-- bucket -> name it "posters" -> Public), THEN run this section.
-- Making a bucket "Public" only controls read access — without these
-- policies, uploads (INSERT) are blocked by default, which is why
-- poster uploads were failing.
-- ============================================================

create policy "authenticated users can upload their own posters"
on storage.objects for insert
to authenticated
with check (bucket_id = 'posters' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "anyone can view posters"
on storage.objects for select
to public
using (bucket_id = 'posters');

create policy "users can replace their own posters"
on storage.objects for update
to authenticated
using (bucket_id = 'posters' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "users can delete their own posters"
on storage.objects for delete
to authenticated
using (bucket_id = 'posters' and (storage.foldername(name))[1] = auth.uid()::text);
