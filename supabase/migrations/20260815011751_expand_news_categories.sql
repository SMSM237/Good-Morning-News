alter table public.digests
  add column if not exists category_keys text[] not null
  default array['biotechnology', 'stocks', 'international_affairs']::text[];

alter table public.digests
  alter column category_counts set default
  '{"biotechnology":0,"stocks":0,"international_affairs":0,"ai_semiconductors":0,"economy_finance":0,"real_estate":0,"science_space":0,"society_policy":0}'::jsonb;

update public.digests
set category_counts =
  '{"biotechnology":0,"stocks":0,"international_affairs":0,"ai_semiconductors":0,"economy_finance":0,"real_estate":0,"science_space":0,"society_policy":0}'::jsonb
  || category_counts;

alter table public.digests drop constraint if exists digests_article_count_check;
alter table public.digests
  add constraint digests_article_count_check check (article_count between 0 and 80);

alter table public.digests
  add constraint digests_category_keys_check check (
    cardinality(category_keys) between 1 and 8
    and category_keys <@ array[
      'biotechnology', 'stocks', 'international_affairs', 'ai_semiconductors',
      'economy_finance', 'real_estate', 'science_space', 'society_policy'
    ]::text[]
  );

alter table public.articles drop constraint if exists articles_category_check;
alter table public.articles
  add constraint articles_category_check check (category in (
    'biotechnology', 'stocks', 'international_affairs', 'ai_semiconductors',
    'economy_finance', 'real_estate', 'science_space', 'society_policy'
  ));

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
  v_category_keys text[];
  v_category_counts jsonb;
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

  if p_payload ? 'categoryKeys'
     and jsonb_typeof(p_payload->'categoryKeys') is distinct from 'array' then
    raise exception 'categoryKeys must be a JSON array';
  end if;

  select array_agg(value order by ordinal)
  into v_category_keys
  from jsonb_array_elements_text(
    coalesce(
      p_payload->'categoryKeys',
      '["biotechnology","stocks","international_affairs"]'::jsonb
    )
  ) with ordinality as selected(value, ordinal);

  if cardinality(v_category_keys) not between 1 and 8
     or cardinality(v_category_keys) <> (
       select count(distinct category_key)::integer
       from unnest(v_category_keys) as selected_category(category_key)
     )
     or not v_category_keys <@ array[
       'biotechnology', 'stocks', 'international_affairs', 'ai_semiconductors',
       'economy_finance', 'real_estate', 'science_space', 'society_policy'
     ]::text[] then
    raise exception 'invalid categoryKeys';
  end if;

  v_digest_date := (p_payload->>'digestDate')::date;
  v_generated_at := (p_payload->>'generatedAt')::timestamptz;
  v_source_runner := nullif(btrim(p_payload->>'sourceRunner'), '');
  if v_source_runner is null then
    raise exception 'sourceRunner is required';
  end if;

  select count(*)::integer into v_article_count
  from jsonb_array_elements(p_payload->'articles');

  if v_article_count < 1 or v_article_count > 80 then
    raise exception 'article count must be between 1 and 80';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_payload->'articles') item
    where not ((item->>'category') = any(v_category_keys))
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

  select jsonb_object_agg(category_key, article_count)
  into v_category_counts
  from (
    select category_key,
      (
        select count(*)::integer
        from jsonb_array_elements(p_payload->'articles') item
        where item->>'category' = category_key
      ) as article_count
    from unnest(array[
      'biotechnology', 'stocks', 'international_affairs', 'ai_semiconductors',
      'economy_finance', 'real_estate', 'science_space', 'society_policy'
    ]::text[]) as allowed_category(category_key)
  ) counts;

  v_status := case
    when not exists (
      select 1
      from unnest(v_category_keys) as selected_category(category_key)
      where coalesce((v_category_counts->>category_key)::integer, 0) <> 10
    ) then 'complete'
    else 'partial'
  end;

  insert into public.digests (
    digest_date, status, generated_at, published_at, article_count,
    category_counts, category_keys, source_runner, updated_at
  ) values (
    v_digest_date, v_status, v_generated_at, null, v_article_count,
    v_category_counts, v_category_keys, v_source_runner, now()
  )
  on conflict (digest_date) do update set
    status = excluded.status,
    generated_at = excluded.generated_at,
    published_at = null,
    article_count = excluded.article_count,
    category_counts = excluded.category_counts,
    category_keys = excluded.category_keys,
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
    'categoryKeys', to_jsonb(v_category_keys),
    'categoryCounts', v_category_counts
  );
end;
$$;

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
  v_category_keys text[];
  v_category_counts jsonb :=
    '{"biotechnology":0,"stocks":0,"international_affairs":0,"ai_semiconductors":0,"economy_finance":0,"real_estate":0,"science_space":0,"society_policy":0}'::jsonb;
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

  if p_payload ? 'categoryKeys'
     and jsonb_typeof(p_payload->'categoryKeys') is distinct from 'array' then
    raise exception 'categoryKeys must be a JSON array';
  end if;

  select array_agg(value order by ordinal)
  into v_category_keys
  from jsonb_array_elements_text(
    coalesce(
      p_payload->'categoryKeys',
      '["biotechnology","stocks","international_affairs"]'::jsonb
    )
  ) with ordinality as selected(value, ordinal);

  if cardinality(v_category_keys) not between 1 and 8
     or cardinality(v_category_keys) <> (
       select count(distinct category_key)::integer
       from unnest(v_category_keys) as selected_category(category_key)
     )
     or not v_category_keys <@ array[
       'biotechnology', 'stocks', 'international_affairs', 'ai_semiconductors',
       'economy_finance', 'real_estate', 'science_space', 'society_policy'
     ]::text[] then
    raise exception 'invalid categoryKeys';
  end if;

  v_digest_date := (p_payload->>'digestDate')::date;
  v_generated_at := (p_payload->>'generatedAt')::timestamptz;
  v_source_runner := nullif(btrim(p_payload->>'sourceRunner'), '');
  if v_source_runner is null then
    raise exception 'sourceRunner is required';
  end if;

  insert into public.digests (
    digest_date, status, generated_at, published_at, article_count,
    category_counts, category_keys, source_runner, updated_at
  ) values (
    v_digest_date, 'failed', v_generated_at, now(), 0,
    v_category_counts, v_category_keys, v_source_runner, now()
  )
  on conflict (digest_date) do update set
    status = 'failed',
    generated_at = excluded.generated_at,
    published_at = now(),
    article_count = 0,
    category_counts = excluded.category_counts,
    category_keys = excluded.category_keys,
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
    'categoryKeys', to_jsonb(v_category_keys),
    'categoryCounts', v_category_counts
  );
end;
$$;

revoke all on function public.ingest_digest(text, jsonb) from public, authenticated;
revoke all on function public.record_failed_digest(text, jsonb) from public, authenticated;
grant execute on function public.ingest_digest(text, jsonb) to anon;
grant execute on function public.record_failed_digest(text, jsonb) to anon;

notify pgrst, 'reload schema';
