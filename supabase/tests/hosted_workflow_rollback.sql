DO $test$
DECLARE
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); r uuid := gen_random_uuid(); ad uuid := gen_random_uuid();
  kase uuid; op uuid; ref text; blocked boolean; n int;
  findings jsonb := '[{"type":"NAME_COMPARISON","status":"DISCREPANCY","confirmed":true}]';
BEGIN
  BEGIN
    -- Test fixtures exist only inside the rolled-back subtransaction.
    insert into auth.users(id,email) values (a,a::text||'@example.invalid'),(b,b::text||'@example.invalid'),(r,r::text||'@example.invalid'),(ad,ad::text||'@example.invalid');
    insert into public.role_assignments(user_id,role) values(a,'citizen'),(b,'citizen'),(r,'reviewer'),(ad,'admin');
    if has_table_privilege('anon','public.cases','SELECT') or has_function_privilege('anon','public.is_admin()','EXECUTE') then raise exception 'anonymous access not blocked'; end if;
    if has_table_privilege('authenticated','public.cases','INSERT') or has_function_privilege('authenticated','public.current_role_of(uuid)','EXECUTE') then raise exception 'direct privilege leak'; end if;
    perform set_config('request.jwt.claim.sub',a::text,true); perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
    set local role authenticated;
    ref := public.submit_case('passport_reissue','DOCUMENT_DISCREPANCY',findings,'["EV-D03"]','v1','case-'||gen_random_uuid()::text);
    if ref not like 'CP-%' then raise exception 'invalid reference'; end if;
    select id into kase from public.cases where public_reference=ref;
    if kase is null or (select status from public.review_requests where case_id=kase) <> 'REQUESTED' then raise exception 'submit failed'; end if;
    blocked := false; begin perform public.submit_case('passport_reissue','DOCUMENT_DISCREPANCY',findings,'["EV-Z99"]','v1',null); exception when others then blocked:=true; end;
    if not blocked then raise exception 'unknown evidence accepted'; end if;
    blocked := false; begin perform public.submit_case('passport_reissue','DOCUMENT_DISCREPANCY','[{"type":"NAME_COMPARISON","status":"DISCREPANCY","confirmed":true,"summary":"free text"}]','[]','v1',null); exception when others then blocked:=true; end;
    if not blocked then raise exception 'nested arbitrary text accepted'; end if;
    blocked:=false; begin perform public.assign_reviewer(kase,r,'normal'); exception when others then blocked:=true; end; if not blocked then raise exception 'citizen assigned reviewer'; end if;
    reset role; perform set_config('request.jwt.claim.sub',b::text,true); perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated')::text,true); set local role authenticated;
    select count(*) into n from public.cases where id=kase; if n<>0 then raise exception 'cross-citizen case leak'; end if;
    blocked:=false; begin perform public.transition_case(kase,'CLOSED'); exception when others then blocked:=true; end; if not blocked then raise exception 'cross-citizen write'; end if;
    reset role; perform set_config('request.jwt.claim.sub',ad::text,true); perform set_config('request.jwt.claims',jsonb_build_object('sub',ad,'role','authenticated')::text,true); set local role authenticated;
    perform public.assign_reviewer(kase,r,'normal'); if (select status from public.review_requests where case_id=kase) <> 'ASSIGNED' then raise exception 'assignment failed'; end if;
    reset role; perform set_config('request.jwt.claim.sub',r::text,true); perform set_config('request.jwt.claims',jsonb_build_object('sub',r,'role','authenticated')::text,true); set local role authenticated;
    blocked:=false; begin update public.review_requests set status='STARTED' where case_id=kase; exception when insufficient_privilege then blocked:=true; end; if not blocked then raise exception 'reviewer direct update allowed'; end if;
    perform public.start_review(kase); if (select case_status from public.cases where id=kase) <> 'IN_REVIEW' then raise exception 'start review failed'; end if;
    blocked:=false; begin perform public.record_opinion(kase,'PREPARATION_GUIDANCE_REVIEWED','Evidence reviewed.','["EV-Z99"]','',null); exception when others then blocked:=true; end; if not blocked then raise exception 'unknown opinion source accepted'; end if;
    blocked:=false; begin perform public.record_opinion(kase,'PREPARATION_GUIDANCE_REVIEWED','sample@example.invalid','[]','',null); exception when others then blocked:=true; end; if not blocked then raise exception 'identity-like opinion accepted'; end if;
    op:=public.record_opinion(kase,'PREPARATION_GUIDANCE_REVIEWED','Evidence reviewed.','["EV-D03"]','Synthetic case only.',null); if op is null then raise exception 'opinion failed'; end if;
    reset role; perform set_config('request.jwt.claim.sub',a::text,true); perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true); set local role authenticated;
    if (select count(*) from public.review_opinions where case_id=kase)<>1 then raise exception 'citizen opinion retrieval failed'; end if;
    reset role; perform set_config('request.jwt.claim.sub',ad::text,true); perform set_config('request.jwt.claims',jsonb_build_object('sub',ad,'role','authenticated')::text,true); set local role authenticated;
    if public.verify_audit_chain(kase)<>0 then raise exception 'audit chain invalid'; end if;
    perform public.transition_case(kase,'CLOSED');
    reset role; perform set_config('request.jwt.claim.sub',r::text,true); perform set_config('request.jwt.claims',jsonb_build_object('sub',r,'role','authenticated')::text,true); set local role authenticated;
    blocked:=false; begin perform public.record_opinion(kase,'PREPARATION_GUIDANCE_REVIEWED','Late correction','[]','',op); exception when others then blocked:=true; end; if not blocked then raise exception 'closed case reopened'; end if;
    if (select count(*) from public.review_requests where case_id=kase)<>0 then raise exception 'closed queue visible'; end if;
    reset role; update public.profiles set active=false where user_id=ad;
    perform set_config('request.jwt.claim.sub',ad::text,true); perform set_config('request.jwt.claims',jsonb_build_object('sub',ad,'role','authenticated')::text,true); set local role authenticated;
    blocked:=false; begin perform public.transition_case(kase,'ARCHIVED'); exception when others then blocked:=true; end; if not blocked then raise exception 'suspended admin permitted'; end if;
    reset role;
    raise exception using errcode='ZX001', message='CivicProof rollback all synthetic fixtures';
  EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL;
  END;
END $test$;
select 'PASS: hosted SQL role/ACL + workflow checks; synthetic auth fixtures rolled back; not browser login' as verification, (select count(*) from public.cases) case_count, (select count(*) from public.profiles) profile_count;