-- Remove editorial count caps only. Preserve authentication, RLS, URL/evidence,
-- duplicate, generation-conflict and idempotency controls exactly as deployed.
do $migration$
declare body text;
begin
  body := pg_get_functiondef('public.ingest_supplemental_feed(text,jsonb)'::regprocedure);
  if strpos(body,'octet_length(p_payload::text) > 256000')=0
     or strpos(body,'jsonb_array_length(p_payload->''items'') not between 1 and 80')=0
     or strpos(body,'v_count > 5 or (v_status = ''ready'' and v_count < 3)')=0 then
    raise exception 'Unexpected existing feed function; manual review required';
  end if;
  body := replace(body,'octet_length(p_payload::text) > 256000','octet_length(p_payload::text) > 2000000');
  body := replace(body,'jsonb_array_length(p_payload->''items'') not between 1 and 80','(jsonb_array_length(p_payload->''items'') < 1 or (v_kind = ''shopping'' and jsonb_array_length(p_payload->''items'') > 80))');
  body := replace(body,'v_count > 5 or (v_status = ''ready'' and v_count < 3)','(v_status = ''ready'' and v_count < 3)');
  execute body;
end $migration$;
