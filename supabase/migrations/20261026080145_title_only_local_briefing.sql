-- Preserve legacy data while accepting authentic title-only publications.
alter table public.articles alter column summary drop not null;
alter table public.digests add column if not exists payload_hash text;

create or replace function public.check_briefing_token(p_token text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_ingest_token(p_token);
  return true;
end $$;
revoke all on function public.check_briefing_token(text) from public;
grant execute on function public.check_briefing_token(text) to anon;

-- Adapt the inspected live functions without discarding their existing validators.
do $migration$
declare fn text;
begin
  fn := pg_get_functiondef('public.ingest_digest(text,jsonb)'::regprocedure);
  if position('or char_length(btrim(item->>''summary'')) not between 20 and 800' in fn) = 0 then
    raise exception 'Unexpected ingest_digest baseline';
  end if;
  fn := replace(fn,
    'or char_length(btrim(item->>''summary'')) not between 20 and 800',
    'or (item->>''summary'' is not null and char_length(btrim(item->>''summary'')) not between 20 and 800)');
  fn := replace(fn, 'or char_length(btrim(item->>''title'')) < 2',
    'or coalesce(char_length(btrim(item->>''title'')),0) < 2');
  fn := replace(fn, 'or char_length(btrim(item->>''publisher'')) < 1',
    'or coalesce(char_length(btrim(item->>''publisher'')),0) < 1');
  fn := replace(fn, 'if v_source_runner is null then', $guard$
  if v_digest_date is null or v_generated_at is null
     or v_digest_date > (now() at time zone 'Asia/Seoul')::date
     or v_digest_date < (now() at time zone 'Asia/Seoul')::date - 29
     or not isfinite(v_generated_at) or v_generated_at > now() then
    raise exception 'invalid edition date';
  end if;
  perform pg_advisory_xact_lock(hashtext('digest:' || v_digest_date::text));
  if exists(select 1 from public.digests where digest_date=v_digest_date and generated_at>v_generated_at and published_at is not null) then
    raise exception 'stale digest';
  end if;
  if exists(select 1 from public.digests where digest_date=v_digest_date and generated_at=v_generated_at and published_at is not null) then
    if exists(select 1 from public.digests where digest_date=v_digest_date and payload_hash=encode(extensions.digest(p_payload::text,'sha256'),'hex')) then
      return (select jsonb_build_object('id',id,'digestDate',digest_date,'status',status,'articleCount',article_count,'categoryKeys',category_keys,'categoryCounts',category_counts,'unchanged',true) from public.digests where digest_date=v_digest_date);
    end if;
    raise exception 'generation conflict';
  end if;
  if exists(select 1 from jsonb_array_elements(p_payload->'articles') item where
    not coalesce(jsonb_typeof(item->'title')='string' and jsonb_typeof(item->'publisher')='string'
      and jsonb_typeof(item->'sourceUrl')='string' and jsonb_typeof(item->'canonicalUrl')='string'
      and (item->>'category')=any(v_category_keys) and (item->>'rank')::integer between 1 and 10,false)
    or (item->>'sourceUrl') !~ '^https?://[^/@[:space:]]+([/?#][^[:space:]]*)?$'
    or (item->>'canonicalUrl') !~ '^https?://[^/@[:space:]]+([/?#][^[:space:]]*)?$'
    or (item->>'publishedAt' is not null and ((item->>'publishedAt')::timestamptz > now() or not isfinite((item->>'publishedAt')::timestamptz)))) then
    raise exception 'invalid article metadata';
  end if;
  if v_source_runner is null then
$guard$);
  fn := replace(fn, 'set published_at = now(), updated_at = now()',
    'set published_at = now(), updated_at = now(), payload_hash=encode(extensions.digest(p_payload::text,''sha256''),''hex'')');
  execute fn;

  fn := pg_get_functiondef('public.ingest_supplemental_feed(text,jsonb)'::regprocedure);
  if position('coalesce(char_length(btrim(v_item->>''summary'')),0) not between 20 and 800 or' in fn)=0 then
    raise exception 'Unexpected supplemental baseline';
  end if;
  fn := replace(fn,
    'v_item ? ''summary'' and jsonb_typeof(v_item->''summary'') is distinct from ''string''',
    'v_item->>''summary'' is not null and jsonb_typeof(v_item->''summary'') is distinct from ''string''');
  fn := replace(fn,
    'coalesce(char_length(btrim(v_item->>''summary'')),0) not between 20 and 800 or',
    '(v_item->>''summary'' is not null and coalesce(char_length(btrim(v_item->>''summary'')),0) not between 20 and 800) or');
  execute fn;
end $migration$;
