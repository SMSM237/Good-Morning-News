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
