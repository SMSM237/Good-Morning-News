-- Proposed only. Review/apply explicitly after consolidated QC; no historical news changes.
create table public.latest_feeds (
  kind text primary key check (kind in ('automotive','shopping')),
  generated_at timestamptz not null,
  status text not null check (status in ('ready','partial')),
  items jsonb not null check (jsonb_typeof(items) = 'array'),
  updated_at timestamptz not null default now()
);
alter table public.latest_feeds enable row level security;
revoke all on public.latest_feeds from public, anon, authenticated;
grant select on public.latest_feeds to anon, authenticated;
create policy latest_feeds_public_read on public.latest_feeds for select to anon, authenticated using (true);

create function private.canonical_feed_url(p_url text) returns text
language plpgsql immutable set search_path = '' as $$
declare v_base text; v_query text; v_authority text; v_path text;
begin
  v_base := split_part(p_url,'#',1);
  v_query := case when strpos(v_base,'?') > 0 then substring(v_base from strpos(v_base,'?')+1) else '' end;
  v_base := split_part(v_base,'?',1);
  v_authority := substring(v_base from '^https?://[^/]+');
  v_path := substring(v_base from char_length(v_authority)+1);
  v_path := coalesce(nullif(regexp_replace(v_path,'/+$',''),''),'/');
  select string_agg(part,'&' order by part) into v_query
    from unnest(string_to_array(v_query,'&')) as query_parts(part)
    where part <> '' and lower(split_part(part,'=',1)) !~ '^(utm_|fbclid$|gclid$|igshid$|mc_cid$|mc_eid$)';
  return lower(v_authority) || v_path || case when v_query is null then '' else '?' || v_query end;
end $$;
revoke all on function private.canonical_feed_url(text) from public,anon,authenticated;

create function public.ingest_supplemental_feed(p_token text, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_hash text; v_kind text; v_generated timestamptz; v_status text;
  v_item jsonb; v_categories text[]; v_seen_ids text[] := '{}';
  v_seen_urls text[] := '{}'; v_seen_titles text[] := '{}'; v_url text; v_title text;
  v_count integer; v_category text; v_previous public.latest_feeds;
begin
  select secret_hash into v_hash from private.app_secrets where name = 'ingest_token';
  if v_hash is null or pg_catalog.encode(extensions.digest(coalesce(p_token,''),'sha256'),'hex') <> v_hash then
    raise exception 'unauthorized';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' or octet_length(p_payload::text) > 256000 then raise exception 'invalid payload'; end if;
  if exists(select 1 from jsonb_object_keys(p_payload) as keys(key) where key not in ('kind','generatedAt','status','items')) then raise exception 'unknown payload field'; end if;
  if jsonb_typeof(p_payload->'kind') is distinct from 'string' or jsonb_typeof(p_payload->'generatedAt') is distinct from 'string' or jsonb_typeof(p_payload->'status') is distinct from 'string' then raise exception 'invalid payload field type'; end if;
  v_kind := p_payload->>'kind'; v_status := p_payload->>'status';
  if v_kind is null or v_kind not in ('automotive','shopping') or v_status is null or v_status not in ('ready','partial') then raise exception 'invalid kind/status'; end if;
  v_generated := (p_payload->>'generatedAt')::timestamptz;
  if v_generated is null or v_generated > now() then raise exception 'invalid generation date'; end if;
  if jsonb_typeof(p_payload->'items') is distinct from 'array' then raise exception 'invalid items'; end if;
  if jsonb_array_length(p_payload->'items') not between 1 and 80 then raise exception 'invalid item count'; end if;
  v_categories := case when v_kind = 'automotive' then array['new_cars','ev_charging','policy','safety_recalls','motorsport','events','industry'] else array['digital','living','car_goods','fashion','beauty','sports','travel','hobby'] end;
  for v_item in select value from jsonb_array_elements(p_payload->'items') loop
    if jsonb_typeof(v_item) <> 'object' or (v_item->>'type') is distinct from v_kind or not coalesce((v_item->>'category') = any(v_categories),false) then raise exception 'invalid item type/category'; end if;
    if exists(select 1 from jsonb_object_keys(v_item) as keys(key) where key not in ('id','type','category','title','sourceUrl','publisher','summary','publishedAt')) then raise exception 'unknown item field'; end if;
    if exists(select 1 from unnest(array['id','type','category','title','sourceUrl']) as required_fields(key) where jsonb_typeof(v_item->key) is distinct from 'string') then raise exception 'invalid item field type'; end if;
    if v_item ? 'summary' and jsonb_typeof(v_item->'summary') is distinct from 'string' then raise exception 'invalid summary type'; end if;
    if v_item ? 'publisher' and jsonb_typeof(v_item->'publisher') is distinct from 'string' then raise exception 'invalid publisher type'; end if;
    if v_item->>'publishedAt' is not null and jsonb_typeof(v_item->'publishedAt') is distinct from 'string' then raise exception 'invalid date type'; end if;
    if coalesce(char_length(btrim(v_item->>'id')),0) not between 1 and 128 or coalesce(char_length(btrim(v_item->>'title')),0) not between 2 and 500 then raise exception 'invalid id/title'; end if;
    v_url := v_item->>'sourceUrl';
    if v_url is null or char_length(v_url) > 2048 or v_url !~ '^https?://[^/@[:space:]]+([/?#][^[:space:]]*)?$' then raise exception 'invalid url'; end if;
    v_url := private.canonical_feed_url(v_url);
    v_title := lower(regexp_replace(btrim(v_item->>'title'), '\s+', ' ', 'g'));
    if (v_item->>'id') = any(v_seen_ids) or v_url = any(v_seen_urls) or v_title = any(v_seen_titles) then raise exception 'duplicate item'; end if;
    v_seen_ids := array_append(v_seen_ids,v_item->>'id'); v_seen_urls := array_append(v_seen_urls,v_url); v_seen_titles := array_append(v_seen_titles,v_title);
    if v_item ? 'publisher' and coalesce(char_length(btrim(v_item->>'publisher')),0) not between 1 and 200 then raise exception 'invalid publisher'; end if;
    if v_kind = 'automotive' then
      if coalesce(char_length(btrim(v_item->>'summary')),0) not between 20 and 800 or coalesce(char_length(btrim(v_item->>'publisher')),0) not between 1 and 200 or v_item->>'publishedAt' is null then raise exception 'missing article evidence'; end if;
      if (v_item->>'publishedAt')::timestamptz > now() then raise exception 'future article'; end if;
    elsif v_item ? 'summary' or v_item->>'publishedAt' is not null then raise exception 'shopping is keyword discovery only'; end if;
  end loop;
  if v_kind = 'automotive' then
    foreach v_category in array v_categories loop
      select count(*) into v_count from jsonb_array_elements(p_payload->'items') where value->>'category' = v_category;
      if v_count > 5 or (v_status = 'ready' and v_count < 3) then raise exception 'invalid automotive completeness'; end if;
    end loop;
  end if;
  -- Serializes inserts as well as updates for each feed without public DML grants.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('latest_feeds:' || v_kind));
  select * into v_previous from public.latest_feeds where kind = v_kind;
  if found then
    if v_previous.generated_at > v_generated then raise exception 'stale feed'; end if;
    if v_previous.generated_at = v_generated then
      if v_previous.items <> p_payload->'items' or v_previous.status <> v_status then raise exception 'generation conflict'; end if;
      return jsonb_build_object('kind',v_kind,'generatedAt',v_generated,'status',v_status,'unchanged',true);
    end if;
  end if;
  insert into public.latest_feeds(kind,generated_at,status,items) values(v_kind,v_generated,v_status,p_payload->'items')
  on conflict(kind) do update set generated_at=excluded.generated_at,status=excluded.status,items=excluded.items,updated_at=now();
  return jsonb_build_object('kind',v_kind,'generatedAt',v_generated,'status',v_status,'unchanged',false);
end $$;
revoke all on function public.ingest_supplemental_feed(text,jsonb) from public, anon, authenticated;
grant execute on function public.ingest_supplemental_feed(text,jsonb) to anon, authenticated;
