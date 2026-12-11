create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  endpoint text not null unique check (char_length(endpoint) between 20 and 2048 and endpoint ~ '^https://'),
  p256dh text not null check (char_length(p256dh) between 16 and 256 and p256dh ~ '^[A-Za-z0-9_-]+$'),
  auth text not null check (char_length(auth) between 16 and 256 and auth ~ '^[A-Za-z0-9_-]+$'),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  disabled_at timestamptz
);

create table public.push_deliveries (
  digest_date date not null,
  subscription_id uuid not null references public.push_subscriptions(id) on delete cascade,
  status text not null check (status in ('sent', 'failed')),
  error_code text,
  attempted_at timestamptz not null default now(),
  primary key (digest_date, subscription_id)
);

create index push_subscriptions_active_idx
  on public.push_subscriptions (last_seen_at desc)
  where disabled_at is null;

alter table public.push_subscriptions enable row level security;
alter table public.push_deliveries enable row level security;

revoke all on table public.push_subscriptions, public.push_deliveries from public, anon, authenticated;
grant select, insert, update, delete on table public.push_subscriptions, public.push_deliveries to service_role;

create or replace function private.require_ingest_token(p_token text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expected_hash text;
begin
  select secret_hash into v_expected_hash
  from private.app_secrets
  where name = 'ingest_token';

  if v_expected_hash is null
     or encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex') <> v_expected_hash then
    raise exception 'unauthorized push operation';
  end if;
end;
$$;

revoke all on function private.require_ingest_token(text) from public, anon, authenticated;

create or replace function public.register_push_subscription(p_token text, p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_endpoint text := p_payload->>'endpoint';
  v_p256dh text := p_payload->>'p256dh';
  v_auth text := p_payload->>'auth';
  v_id uuid;
begin
  perform private.require_ingest_token(p_token);

  if v_endpoint is null or char_length(v_endpoint) not between 20 and 2048 or v_endpoint !~ '^https://' then
    raise exception 'invalid push endpoint';
  end if;
  if v_p256dh is null or char_length(v_p256dh) not between 16 and 256 or v_p256dh !~ '^[A-Za-z0-9_-]+$' then
    raise exception 'invalid p256dh key';
  end if;
  if v_auth is null or char_length(v_auth) not between 16 and 256 or v_auth !~ '^[A-Za-z0-9_-]+$' then
    raise exception 'invalid auth key';
  end if;

  if not exists (select 1 from public.push_subscriptions where endpoint = v_endpoint)
     and (select count(*) from public.push_subscriptions where disabled_at is null) >= 20 then
    raise exception 'active push subscription limit reached';
  end if;

  insert into public.push_subscriptions (endpoint, p256dh, auth)
  values (v_endpoint, v_p256dh, v_auth)
  on conflict (endpoint) do update set
    p256dh = excluded.p256dh,
    auth = excluded.auth,
    last_seen_at = now(),
    disabled_at = null
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function public.list_pending_push_subscriptions(
  p_token text,
  p_digest_date date,
  p_force boolean default false
)
returns table (subscription_id uuid, endpoint text, p256dh text, auth text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_ingest_token(p_token);

  if not exists (
    select 1 from public.digests
    where digest_date = p_digest_date and published_at is not null
  ) then
    raise exception 'published digest not found';
  end if;

  return query
  select s.id, s.endpoint, s.p256dh, s.auth
  from public.push_subscriptions s
  where s.disabled_at is null
    and (
      p_force
      or not exists (
        select 1
        from public.push_deliveries d
        where d.digest_date = p_digest_date
          and d.subscription_id = s.id
          and d.status = 'sent'
      )
    )
  order by s.created_at
  limit 20;
end;
$$;

create or replace function public.record_push_delivery(
  p_token text,
  p_digest_date date,
  p_subscription_id uuid,
  p_status text,
  p_error_code text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_ingest_token(p_token);
  if p_status not in ('sent', 'failed') then
    raise exception 'invalid push delivery status';
  end if;

  insert into public.push_deliveries (
    digest_date, subscription_id, status, error_code, attempted_at
  ) values (
    p_digest_date, p_subscription_id, p_status, left(p_error_code, 80), now()
  )
  on conflict (digest_date, subscription_id) do update set
    status = excluded.status,
    error_code = excluded.error_code,
    attempted_at = now();
end;
$$;

create or replace function public.disable_push_subscription(
  p_token text,
  p_subscription_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_ingest_token(p_token);
  update public.push_subscriptions
  set disabled_at = now()
  where id = p_subscription_id;
end;
$$;

revoke all on function public.register_push_subscription(text, jsonb) from public, authenticated;
revoke all on function public.list_pending_push_subscriptions(text, date, boolean) from public, authenticated;
revoke all on function public.record_push_delivery(text, date, uuid, text, text) from public, authenticated;
revoke all on function public.disable_push_subscription(text, uuid) from public, authenticated;

grant execute on function public.register_push_subscription(text, jsonb) to anon;
grant execute on function public.list_pending_push_subscriptions(text, date, boolean) to anon;
grant execute on function public.record_push_delivery(text, date, uuid, text, text) to anon;
grant execute on function public.disable_push_subscription(text, uuid) to anon;

notify pgrst, 'reload schema';
