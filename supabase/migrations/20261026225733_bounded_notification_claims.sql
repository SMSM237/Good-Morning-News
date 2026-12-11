-- Bound each invocation to one concurrent batch; untouched recipients remain pending.
do $migration$
declare v_definition text;
begin
 select pg_get_functiondef('public.claim_daily_notifications(text,date,text,text,boolean)'::regprocedure) into v_definition;
 if position('perform private.require_ingest_token(p_token)' in v_definition)=0 then raise exception 'notification token guard missing'; end if;
 if position('if v_claim.state=''pending''' in v_definition)=0 then raise exception 'unexpected claim function'; end if;
 v_definition := replace(v_definition, '    if v_claim.state=''pending''', '    if jsonb_array_length(v_claims)>=10 then continue; end if;' || chr(10) || '    if v_claim.state=''pending''');
 execute v_definition;
end;
$migration$;
notify pgrst,'reload schema';
