-- Proposal for main's reviewed live migration. No existing rows/subscriptions/keys are deleted.
create table if not exists private.daily_notification_deliveries (
  edition_date date not null,
  subscription_id uuid not null references public.push_subscriptions(id) on delete cascade,
  purpose text not null default 'daily',
  state text not null check (state in ('pending','inflight','accepted','retryable','expired','unknown')),
  notice_kind text not null check (notice_kind in ('ready','delay')),
  claim_id uuid not null default gen_random_uuid(),
  attempts integer not null default 0 check (attempts between 0 and 5),
  claimed_at timestamptz,
  next_retry_at timestamptz,
  completed_at timestamptz,
  error_code text,
  primary key (edition_date,subscription_id,purpose)
);
alter table private.daily_notification_deliveries enable row level security;
revoke all on private.daily_notification_deliveries from public,anon,authenticated;
grant all on private.daily_notification_deliveries to service_role;

-- Carry forward already accepted legacy deliveries; never repeat them on cutover.
insert into private.daily_notification_deliveries(edition_date,subscription_id,purpose,state,notice_kind,attempts,completed_at)
select digest_date,subscription_id,'daily','accepted','ready',1,attempted_at
from public.push_deliveries where status='sent'
on conflict do nothing;

create or replace function public.claim_daily_notifications(
  p_token text,p_digest_date date,p_notice_kind text,p_purpose text default 'daily',p_force boolean default false
) returns jsonb
language plpgsql security definer set search_path=''
as $$
declare
  v_now timestamptz := now();
  v_cutoff timestamptz;
  v_sub public.push_subscriptions;
  v_claim private.daily_notification_deliveries;
  v_claims jsonb := '[]'::jsonb;
  v_active integer;
  v_eligible integer;
  v_accepted integer;
  v_unknown integer;
  v_inflight integer;
  v_retryable integer;
begin
  perform private.require_ingest_token(p_token);
  if p_digest_date is null or p_digest_date <> (v_now at time zone 'Asia/Seoul')::date then raise exception 'invalid notification date'; end if;
  if p_notice_kind is null or p_notice_kind not in ('ready','delay') then raise exception 'invalid notice kind'; end if;
  if p_purpose is null or not ((p_purpose='daily' and not coalesce(p_force,false)) or (p_purpose ~ '^test:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' and p_force)) then raise exception 'invalid notification purpose'; end if;
  v_cutoff := (p_digest_date::text || ' 07:00:00 Asia/Seoul')::timestamptz;
  if p_purpose='daily' and (v_now < v_cutoff or v_now > (p_digest_date::text || ' 12:00:00 Asia/Seoul')::timestamptz) then raise exception 'notification window closed'; end if;
  -- Serializes claims including first inserts; completed sends do not hold this lock.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('daily-notice:' || p_digest_date::text || ':' || p_purpose));
  -- A worker might have sent just before dying. Never blindly resend an abandoned claim.
  update private.daily_notification_deliveries set state='unknown',error_code='ABANDONED_CLAIM',completed_at=v_now
  where edition_date=p_digest_date and purpose=p_purpose and state='inflight' and claimed_at < v_now-interval '5 minutes';
  update private.daily_notification_deliveries set state='unknown',error_code='ATTEMPT_LIMIT',completed_at=v_now
  where edition_date=p_digest_date and purpose=p_purpose and state='retryable' and attempts>=5;

  for v_sub in select * from public.push_subscriptions s where s.disabled_at is null and (p_force or s.created_at <= v_cutoff) order by s.created_at,s.id loop
    -- Also protect legacy sent rows created after this migration during staged deployment.
    if p_purpose='daily' and exists(select 1 from public.push_deliveries d where d.digest_date=p_digest_date and d.subscription_id=v_sub.id and d.status='sent') then
      insert into private.daily_notification_deliveries(edition_date,subscription_id,purpose,state,notice_kind,attempts,completed_at)
      values(p_digest_date,v_sub.id,p_purpose,'accepted','ready',1,v_now) on conflict do nothing;
    end if;
    select * into v_claim from private.daily_notification_deliveries d where d.edition_date=p_digest_date and d.subscription_id=v_sub.id and d.purpose=p_purpose;
    if not found then
      insert into private.daily_notification_deliveries(edition_date,subscription_id,purpose,state,notice_kind)
      values(p_digest_date,v_sub.id,p_purpose,'pending',p_notice_kind) returning * into v_claim;
    end if;
    if v_claim.state='pending' or (v_claim.state='retryable' and v_claim.attempts<5 and coalesce(v_claim.next_retry_at,v_now)<=v_now) then
      update private.daily_notification_deliveries set state='inflight',notice_kind=p_notice_kind,claim_id=gen_random_uuid(),claimed_at=v_now,attempts=attempts+1,next_retry_at=null,error_code=null
      where edition_date=p_digest_date and subscription_id=v_sub.id and purpose=p_purpose returning * into v_claim;
      v_claims := v_claims || jsonb_build_array(jsonb_build_object('subscription_id',v_sub.id,'claim_id',v_claim.claim_id,'endpoint',v_sub.endpoint,'p256dh',v_sub.p256dh,'auth',v_sub.auth));
    end if;
  end loop;
  select count(*)::integer into v_active from public.push_subscriptions where disabled_at is null;
  select count(*)::integer into v_eligible from public.push_subscriptions where disabled_at is null and (p_force or created_at<=v_cutoff);
  select count(*) filter(where d.state='accepted')::integer,count(*) filter(where d.state='unknown')::integer,count(*) filter(where d.state='inflight')::integer,count(*) filter(where d.state='retryable')::integer
  into v_accepted,v_unknown,v_inflight,v_retryable
  from private.daily_notification_deliveries d join public.push_subscriptions s on s.id=d.subscription_id
  where d.edition_date=p_digest_date and d.purpose=p_purpose and s.disabled_at is null and (p_force or s.created_at<=v_cutoff);
  return jsonb_build_object('active',v_active,'eligible',v_eligible,'accepted',v_accepted,'unknown',v_unknown,'inflight',v_inflight,'retryable',v_retryable,'claims',v_claims);
end;
$$;

create or replace function public.complete_daily_notification(
  p_token text,p_digest_date date,p_subscription_id uuid,p_purpose text,p_claim_id uuid,p_state text,p_error_code text default null
) returns boolean
language plpgsql security definer set search_path=''
as $$
declare v_attempts integer;
begin
  perform private.require_ingest_token(p_token);
  if p_state is null or p_state not in ('accepted','retryable','expired','unknown') then raise exception 'invalid delivery state'; end if;
  update private.daily_notification_deliveries set state=p_state,completed_at=now(),error_code=left(p_error_code,80),
    next_retry_at=case when p_state='retryable' then now() + (least(3600,60*power(2,least(attempts,6)))::text || ' seconds')::interval else null end
  where edition_date=p_digest_date and subscription_id=p_subscription_id and purpose=p_purpose and claim_id=p_claim_id and state='inflight'
  returning attempts into v_attempts;
  if not found then return false; end if;
  if p_state='expired' then update public.push_subscriptions set disabled_at=coalesce(disabled_at,now()) where id=p_subscription_id; end if;
  if p_purpose='daily' and p_state in ('accepted','retryable','expired','unknown') then
    insert into public.push_deliveries(digest_date,subscription_id,status,error_code,attempted_at)
    values(p_digest_date,p_subscription_id,case when p_state='accepted' then 'sent' else 'failed' end,left(p_error_code,80),now())
    on conflict(digest_date,subscription_id) do update set status=excluded.status,error_code=excluded.error_code,attempted_at=excluded.attempted_at;
  end if;
  return true;
end;
$$;
revoke all on function public.claim_daily_notifications(text,date,text,text,boolean) from public,anon,authenticated;
revoke all on function public.complete_daily_notification(text,date,uuid,text,uuid,text,text) from public,anon,authenticated;
grant execute on function public.claim_daily_notifications(text,date,text,text,boolean) to anon;
grant execute on function public.complete_daily_notification(text,date,uuid,text,uuid,text,text) to anon;
notify pgrst,'reload schema';
