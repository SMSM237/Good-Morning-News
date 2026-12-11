create extension if not exists pgcrypto with schema extensions;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table private.app_secrets (
  name text primary key,
  secret_hash text not null,
  updated_at timestamptz not null default now()
);

revoke all on table private.app_secrets from public, anon, authenticated;

create table public.digests (
  id uuid primary key default gen_random_uuid(),
  digest_date date not null unique,
  status text not null check (status in ('complete', 'partial', 'failed')),
  generated_at timestamptz not null,
  published_at timestamptz,
  article_count integer not null default 0 check (article_count between 0 and 30),
  category_counts jsonb not null default '{"biotechnology":0,"stocks":0,"international_affairs":0}'::jsonb,
  source_runner text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.articles (
  id uuid primary key default gen_random_uuid(),
  digest_id uuid not null references public.digests(id) on delete cascade,
  category text not null check (category in ('biotechnology', 'stocks', 'international_affairs')),
  rank integer not null check (rank between 1 and 10),
  title text not null check (char_length(btrim(title)) >= 2),
  summary text not null check (char_length(btrim(summary)) between 20 and 800),
  publisher text not null check (char_length(btrim(publisher)) >= 1),
  source_url text not null check (source_url ~ '^https?://'),
  canonical_url text not null check (canonical_url ~ '^https?://'),
  published_at timestamptz,
  thumbnail_url text,
  source_retrieved_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (digest_id, category, rank),
  unique (digest_id, canonical_url)
);

create index articles_digest_category_rank_idx
  on public.articles (digest_id, category, rank);
create index digests_published_date_idx
  on public.digests (digest_date desc)
  where published_at is not null;

alter table public.digests enable row level security;
alter table public.articles enable row level security;

revoke all on table public.digests, public.articles from anon, authenticated;
grant select on table public.digests, public.articles to anon, authenticated;
grant select, insert, update, delete on table public.digests, public.articles to service_role;

create policy digests_public_read
  on public.digests
  for select
  to anon, authenticated
  using (published_at is not null);

create policy articles_public_read
  on public.articles
  for select
  to anon, authenticated
  using (
    exists (
      select 1
      from public.digests
      where digests.id = articles.digest_id
        and digests.published_at is not null
    )
  );

create or replace function public.ingest_digest(p_token text, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, private, extensions, pg_temp
as $$
declare
  v_expected_hash text;
  v_digest_id uuid;
  v_digest_date date;
  v_generated_at timestamptz;
  v_source_runner text;
  v_article_count integer;
  v_bio_count integer;
  v_stocks_count integer;
  v_world_count integer;
  v_status text;
begin
  select secret_hash into v_expected_hash
  from private.app_secrets
  where name = 'ingest_token';

  if v_expected_hash is null
     or encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex') <> v_expected_hash then
    raise exception 'unauthorized ingestion';
  end if;

  if jsonb_typeof(p_payload->'articles') is distinct from 'array' then
    raise exception 'articles must be a JSON array';
  end if;

  v_digest_date := (p_payload->>'digestDate')::date;
  v_generated_at := (p_payload->>'generatedAt')::timestamptz;
  v_source_runner := nullif(btrim(p_payload->>'sourceRunner'), '');
  if v_source_runner is null then
    raise exception 'sourceRunner is required';
  end if;

  select count(*)::integer,
         count(*) filter (where item->>'category' = 'biotechnology')::integer,
         count(*) filter (where item->>'category' = 'stocks')::integer,
         count(*) filter (where item->>'category' = 'international_affairs')::integer
    into v_article_count, v_bio_count, v_stocks_count, v_world_count
  from jsonb_array_elements(p_payload->'articles') item;

  if v_article_count < 1 or v_article_count > 30 then
    raise exception 'article count must be between 1 and 30';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_payload->'articles') item
    where item->>'category' not in ('biotechnology', 'stocks', 'international_affairs')
       or (item->>'rank')::integer not between 1 and 10
       or char_length(btrim(item->>'title')) < 2
       or char_length(btrim(item->>'summary')) not between 20 and 800
       or char_length(btrim(item->>'publisher')) < 1
       or item->>'sourceUrl' !~ '^https?://'
       or item->>'canonicalUrl' !~ '^https?://'
  ) then
    raise exception 'one or more articles are invalid';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_payload->'articles') item
    group by item->>'category', (item->>'rank')::integer
    having count(*) > 1
  ) then
    raise exception 'duplicate category rank';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_payload->'articles') item
    group by item->>'canonicalUrl'
    having count(*) > 1
  ) then
    raise exception 'duplicate canonical source URL';
  end if;

  v_status := case
    when v_article_count = 30 and v_bio_count = 10 and v_stocks_count = 10 and v_world_count = 10
    then 'complete'
    else 'partial'
  end;

  insert into public.digests (
    digest_date, status, generated_at, published_at, article_count,
    category_counts, source_runner, updated_at
  ) values (
    v_digest_date, v_status, v_generated_at, null, v_article_count,
    jsonb_build_object(
      'biotechnology', v_bio_count,
      'stocks', v_stocks_count,
      'international_affairs', v_world_count
    ),
    v_source_runner, now()
  )
  on conflict (digest_date) do update set
    status = excluded.status,
    generated_at = excluded.generated_at,
    published_at = null,
    article_count = excluded.article_count,
    category_counts = excluded.category_counts,
    source_runner = excluded.source_runner,
    updated_at = now()
  returning id into v_digest_id;

  delete from public.articles where digest_id = v_digest_id;

  insert into public.articles (
    digest_id, category, rank, title, summary, publisher,
    source_url, canonical_url, published_at, thumbnail_url, source_retrieved_at
  )
  select
    v_digest_id,
    item->>'category',
    (item->>'rank')::integer,
    btrim(item->>'title'),
    btrim(item->>'summary'),
    btrim(item->>'publisher'),
    item->>'sourceUrl',
    item->>'canonicalUrl',
    nullif(item->>'publishedAt', '')::timestamptz,
    nullif(item->>'thumbnailUrl', ''),
    v_generated_at
  from jsonb_array_elements(p_payload->'articles') item;

  update public.digests
  set published_at = now(), updated_at = now()
  where id = v_digest_id;

  delete from public.digests
  where digest_date < (v_digest_date - 29)
    and id <> v_digest_id;

  return jsonb_build_object(
    'id', v_digest_id,
    'digestDate', v_digest_date,
    'status', v_status,
    'articleCount', v_article_count,
    'categoryCounts', jsonb_build_object(
      'biotechnology', v_bio_count,
      'stocks', v_stocks_count,
      'international_affairs', v_world_count
    )
  );
end;
$$;

revoke all on function public.ingest_digest(text, jsonb) from public, authenticated;
grant execute on function public.ingest_digest(text, jsonb) to anon;

create or replace function private.guard_digest_date()
returns trigger
language plpgsql
security definer
set search_path = private, public, pg_temp
as $$
declare
  v_today date := (current_timestamp at time zone 'Asia/Seoul')::date;
begin
  if new.digest_date < (v_today - 29) then
    raise exception 'digest date must be within the latest 30 days';
  end if;
  if new.digest_date > v_today then
    raise exception 'digest date cannot be in the future';
  end if;
  return new;
end;
$$;

drop trigger if exists digests_guard_date on public.digests;
create trigger digests_guard_date
before insert or update of digest_date on public.digests
for each row execute function private.guard_digest_date();

create or replace function public.record_failed_digest(p_token text, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, private, extensions, pg_temp
as $$
declare
  v_expected_hash text;
  v_digest_id uuid;
  v_digest_date date;
  v_generated_at timestamptz;
  v_source_runner text;
begin
  select secret_hash into v_expected_hash
  from private.app_secrets
  where name = 'ingest_token';

  if v_expected_hash is null
     or encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex') <> v_expected_hash then
    raise exception 'unauthorized ingestion';
  end if;

  if jsonb_typeof(p_payload->'articles') is distinct from 'array'
     or jsonb_array_length(p_payload->'articles') <> 0 then
    raise exception 'failed edition must contain zero articles';
  end if;

  v_digest_date := (p_payload->>'digestDate')::date;
  v_generated_at := (p_payload->>'generatedAt')::timestamptz;
  v_source_runner := nullif(btrim(p_payload->>'sourceRunner'), '');
  if v_source_runner is null then
    raise exception 'sourceRunner is required';
  end if;

  insert into public.digests (
    digest_date, status, generated_at, published_at, article_count,
    category_counts, source_runner, updated_at
  ) values (
    v_digest_date, 'failed', v_generated_at, now(), 0,
    '{"biotechnology":0,"stocks":0,"international_affairs":0}'::jsonb,
    v_source_runner, now()
  )
  on conflict (digest_date) do update set
    status = 'failed',
    generated_at = excluded.generated_at,
    published_at = now(),
    article_count = 0,
    category_counts = excluded.category_counts,
    source_runner = excluded.source_runner,
    updated_at = now()
  returning id into v_digest_id;

  delete from public.articles where digest_id = v_digest_id;

  delete from public.digests
  where digest_date < (v_digest_date - 29)
    and id <> v_digest_id;

  return jsonb_build_object(
    'id', v_digest_id,
    'digestDate', v_digest_date,
    'status', 'failed',
    'articleCount', 0,
    'categoryCounts', jsonb_build_object(
      'biotechnology', 0,
      'stocks', 0,
      'international_affairs', 0
    )
  );
end;
$$;

revoke all on function public.record_failed_digest(text, jsonb) from public, authenticated;
grant execute on function public.record_failed_digest(text, jsonb) to anon;

notify pgrst, 'reload schema';

alter default privileges for role postgres in schema public
  revoke select, insert, update, delete on tables from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke execute on functions from public, anon, authenticated;
alter default privileges for role postgres in schema public
  revoke usage, select on sequences from anon, authenticated;

notify pgrst, 'reload schema';
