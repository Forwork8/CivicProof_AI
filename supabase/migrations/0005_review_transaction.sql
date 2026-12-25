-- 0005: synthetic review workflow closure. Apply after 0004; no data deletion.
-- All authoritative writes go through transactional workflow RPCs.
-- Existing orphan cases are not silently repaired: operator must review them.
drop policy if exists cases_owner_insert on public.cases;
drop policy if exists findings_owner_insert on public.case_findings;
drop policy if exists consent_owner_insert on public.consent_events;
drop policy if exists review_requests_owner_insert on public.review_requests;
drop policy if exists review_requests_reviewer_update on public.review_requests;
drop policy if exists review_requests_admin_all on public.review_requests;
drop policy if exists opinions_reviewer_insert on public.review_opinions;
create policy review_requests_admin_select on public.review_requests for select to authenticated using (public.is_admin());
drop policy if exists review_requests_reviewer_select on public.review_requests;
create policy review_requests_reviewer_select on public.review_requests for select to authenticated
  using (assigned_reviewer_id=auth.uid() and public.is_case_assigned_reviewer(case_id));
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path=public
as $$ select coalesce(public.current_role_of(auth.uid())='admin' and public.profile_active(auth.uid()),false) $$;
create or replace function public.is_reviewer() returns boolean language sql stable security definer set search_path=public
as $$ select coalesce(public.current_role_of(auth.uid())='reviewer' and public.profile_active(auth.uid()),false) $$;
create or replace function public.is_case_assigned_reviewer(p_case uuid) returns boolean language sql stable security definer set search_path=public
as $$ select public.is_reviewer() and exists(
  select 1 from public.review_requests rr join public.cases c on c.id=rr.case_id
  where rr.case_id=p_case and rr.assigned_reviewer_id=auth.uid() and rr.status in ('ASSIGNED','STARTED')
    and c.case_status in ('SUBMITTED','IN_REVIEW','REVIEWED','NEEDS_MORE_INFORMATION')
) $$;
-- Registry snapshot pinned to the project's 28 evidence IDs. A registry change requires a new migration.
create or replace function public.valid_evidence_refs(p_refs jsonb) returns boolean language plpgsql immutable set search_path=public as $$
begin
  if jsonb_typeof(p_refs) is distinct from 'array' then return false; end if;
  if jsonb_array_length(p_refs)>10 then return false; end if;
  return not exists (select 1 from jsonb_array_elements(p_refs) x(value)
    where jsonb_typeof(x.value)<>'string' or (x.value #>> '{}') not in ('EV-D01','EV-D02','EV-D03','EV-D04','EV-D05','EV-D06','EV-D07','EV-D08','EV-D09','EV-D10','EV-D11','EV-G01','EV-I01','EV-I02','EV-I03','EV-I04','EV-I05','EV-I06','EV-I07','EV-I08','EV-I09','EV-I10','EV-I11','EV-I12','EV-I13','EV-I15','EV-I16','EV-P01'));
end $$;

create or replace function public.submit_case(
  p_service text,
  p_review_reason text,
  p_findings jsonb,
  p_evidence_ids jsonb,
  p_consent_version text,
  p_idempotency_key text default null
) returns text
language plpgsql security definer set search_path = public
as $fn$
declare
  v_case uuid;
  v_reference text;
  v_finding jsonb;
  v_request uuid;
  v_types text[] := array['NAME_COMPARISON','DOB_COMPARISON','ASSISTANT_FINDING'];
  v_states text[] := array['CONSISTENT','DISCREPANCY','MISSING','UNCONFIRMED','AMBIGUOUS','INVALID_FORMAT'];
  v_reasons text[] := array['DOCUMENT_DISCREPANCY','MISSING_CONFIRMATION','AMBIGUOUS_CONTEXT',
    'INSUFFICIENT_EVIDENCE','CONFLICTING_SOURCE','PENDING_SPECIALIST_REVIEW',
    'UNSUPPORTED_REQUIREMENT','LOW_QUALITY_EXTRACTION'];
begin
  if not public.profile_active(auth.uid()) then
    raise exception 'forbidden: this account is suspended and cannot submit new cases';
  end if;
  if p_service is distinct from 'passport_reissue' then
    raise exception 'unsupported service scope';
  end if;
  if not coalesce(p_review_reason = any(v_reasons),false) then
    raise exception 'invalid review reason';
  end if;
  if p_consent_version is distinct from 'v1' then
    raise exception 'invalid consent version';
  end if;
  if jsonb_typeof(p_findings) is distinct from 'array'
     or jsonb_array_length(p_findings) = 0 or jsonb_array_length(p_findings) > 10 then
    raise exception 'findings must be a non-empty array of at most 10 entries';
  end if;
  if not public.valid_evidence_refs(p_evidence_ids) then
    raise exception 'invalid evidence references';
  end if;

  if p_idempotency_key is not null and p_idempotency_key !~ '^case-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'invalid idempotency key';
  end if;
  insert into public.cases (owner_id, service, idempotency_key)
  values (auth.uid(), p_service, coalesce(p_idempotency_key, 'k-' || gen_random_uuid()::text))
  returning id, public_reference into v_case, v_reference;

  for v_finding in select * from jsonb_array_elements(p_findings)
  loop
    if jsonb_typeof(v_finding) is distinct from 'object' or (v_finding - array['type','status','confirmed']) <> '{}'::jsonb then
      raise exception 'unexpected finding fields';
    end if;
    if not coalesce(v_finding->>'type' = any(v_types), false) then
      raise exception 'invalid finding type';
    end if;
    if not coalesce(v_finding->>'status' = any(v_states), false) then
      raise exception 'invalid comparison status';
    end if;
    if jsonb_typeof(v_finding->'confirmed') is distinct from 'boolean' then
      raise exception 'finding confirmation flag must be a boolean';
    end if;
    insert into public.case_findings (case_id, finding_type, comparison_status, confirmed, safe_summary)
    values (v_case, v_finding->>'type', v_finding->>'status', (v_finding->>'confirmed')::boolean,
            (v_finding->>'type') || ': ' || (v_finding->>'status'));
  end loop;

  insert into public.consent_events (case_id, owner_id, consent_version)
  values (v_case, auth.uid(), p_consent_version);

  insert into public.audit_events (case_id, event_type, actor_id, actor_role, event_metadata)
  values (v_case, 'CONSENT_RECORDED', auth.uid(), 'citizen', jsonb_build_object('version', p_consent_version));
  insert into public.audit_events (case_id, event_type, actor_id, actor_role, event_metadata)
  values (v_case, 'CASE_SUBMITTED', auth.uid(), 'citizen',
          jsonb_build_object('reason', p_review_reason, 'evidence', p_evidence_ids));
  insert into public.audit_events (case_id, event_type, actor_id, actor_role)
  values (v_case, 'FINDING_CREATED', auth.uid(), 'citizen');

  insert into public.review_requests(case_id, review_reason) values (v_case,p_review_reason) returning id into v_request;
  insert into public.audit_events(case_id,event_type,actor_id,actor_role,related_record_id)
    values(v_case,'REVIEW_REQUESTED',auth.uid(),'citizen',v_request);
  return v_reference;
end $fn$;


create or replace function public.assign_reviewer(
  p_case uuid, p_reviewer uuid, p_priority text default 'normal'
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_request uuid;
begin
  if not public.is_admin() then
    raise exception 'forbidden: only administrators assign reviewers';
  end if;
  perform 1 from public.cases where id=p_case and case_status in ('SUBMITTED','NEEDS_MORE_INFORMATION') for update;
  if not found then raise exception 'case is not assignable'; end if;
  if not public.profile_active(p_reviewer) then raise exception 'reviewer profile is inactive'; end if;
  if not exists (select 1 from public.role_assignments ra
                 where ra.user_id = p_reviewer and ra.role = 'reviewer' and ra.revoked_at is null) then
    raise exception 'invalid reviewer: user has no active reviewer role';
  end if;
  if p_priority not in ('low', 'normal', 'high') then
    raise exception 'invalid priority';
  end if;

  update public.review_requests rr
     set assigned_reviewer_id = p_reviewer,
         assigned_at = now(),
         status = 'ASSIGNED',
         priority = p_priority
   where rr.case_id = p_case
     and rr.status = 'REQUESTED' and rr.assigned_reviewer_id is null
  returning rr.id into v_request;
  if v_request is null then
    raise exception 'case % has no open review request to assign', p_case;
  end if;

  insert into public.audit_events (case_id, event_type, actor_id, actor_role, event_metadata, related_record_id)
  values (p_case, 'REVIEWER_ASSIGNED', auth.uid(), 'admin',
          jsonb_build_object('reviewer', p_reviewer, 'priority', p_priority), v_request);
  return v_request;
end $$;


create or replace function public.start_review(p_case uuid) returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  v_count integer;
begin
  if not public.is_reviewer() then
    raise exception 'forbidden: reviewer role is not active for this user';
  end if;
  if not public.profile_active(auth.uid()) then
    raise exception 'forbidden: this account is suspended and cannot review';
  end if;
  perform 1 from public.cases where id=p_case and case_status in ('SUBMITTED','NEEDS_MORE_INFORMATION') for update;
  if not found then raise exception 'case cannot be started'; end if;
  update public.review_requests rr
     set status = 'STARTED'
   where rr.case_id = p_case
     and rr.assigned_reviewer_id = auth.uid()
     and rr.status = 'ASSIGNED'
  returning 1 into v_count;
  if v_count is null then
    raise exception 'forbidden: no assigned review request to start for this user';
  end if;
  update public.cases set case_status = 'IN_REVIEW'
   where id = p_case and case_status in ('SUBMITTED', 'NEEDS_MORE_INFORMATION');
  insert into public.audit_events (case_id, event_type, actor_id, actor_role)
  values (p_case, 'REVIEW_STARTED', auth.uid(), 'reviewer');
  return true;
end $$;


create or replace function public.record_opinion(
  p_case uuid, p_outcome text, p_opinion text,
  p_evidence jsonb default '[]'::jsonb, p_limitations text default '',
  p_supersedes uuid default null
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_opinion uuid;
  v_correction boolean := p_supersedes is not null;
begin
  if not public.is_reviewer() then
    raise exception 'forbidden: reviewer role is not active for this user';
  end if;
  if not public.profile_active(auth.uid()) then
    raise exception 'forbidden: this account is suspended and cannot review';
  end if;
  perform 1 from public.cases where id=p_case and case_status in ('IN_REVIEW','REVIEWED','NEEDS_MORE_INFORMATION') for update;
  if not found then raise exception 'case is not open for review'; end if;
  if not public.valid_evidence_refs(p_evidence) then raise exception 'invalid evidence references'; end if;
  if p_opinion is null or char_length(btrim(p_opinion)) not between 1 and 2000 or p_limitations is null or char_length(p_limitations)>500 then raise exception 'invalid opinion text'; end if;
  if (p_opinion || ' ' || p_limitations) ~* '(https?://|[[:alnum:]_.+-]+@[[:alnum:]_.-]+|[0-9০-৯]{8,}|[a-z]{1,2}[0-9০-৯]{6,8})' then raise exception 'identifier-like or external link content is not allowed'; end if;
  if not exists (select 1 from public.review_requests rr
                 where rr.case_id = p_case and rr.assigned_reviewer_id = auth.uid()
                   and rr.status = 'STARTED') then
    raise exception 'forbidden: only the assigned reviewer of an in-review case records opinions';
  end if;
  if p_outcome not in ('MORE_INFORMATION_REQUIRED', 'SOURCE_CLARIFICATION_RECOMMENDED',
                       'DOCUMENT_CORRECTION_REVIEW_RECOMMENDED', 'INSUFFICIENT_EVIDENCE',
                       'PREPARATION_GUIDANCE_REVIEWED') then
    raise exception 'invalid review outcome';
  end if;
  if v_correction and not exists (select 1 from public.review_opinions o
                                 where o.id = p_supersedes and o.case_id = p_case and o.reviewer_id=auth.uid()) then
    raise exception 'invalid correction target';
  end if;

  insert into public.review_opinions (case_id, reviewer_id, review_outcome, opinion_text, evidence_refs, limitations, supersedes_opinion_id)
  values (p_case, auth.uid(), p_outcome, p_opinion, p_evidence, p_limitations, p_supersedes)
  returning id into v_opinion;

  insert into public.audit_events (case_id, event_type, actor_id, actor_role, event_metadata, related_record_id)
  values (p_case, case when v_correction then 'OPINION_CORRECTED' else 'OPINION_ADDED' end,
          auth.uid(), 'reviewer', jsonb_build_object('outcome', p_outcome), v_opinion);

  if p_outcome = 'MORE_INFORMATION_REQUIRED' then
    update public.cases set case_status = 'NEEDS_MORE_INFORMATION' where id = p_case;
  else
    update public.cases set case_status = 'REVIEWED' where id = p_case;
  end if;
  return v_opinion;
end $$;

create or replace function public.transition_case(p_case uuid, p_new_status text) returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  v_current text;
  v_owner uuid;
begin
  select case_status, owner_id into v_current, v_owner from public.cases where id = p_case for update;
  if v_current is null then raise exception 'case not found'; end if;
  if not public.profile_active(auth.uid()) or (v_owner is distinct from auth.uid() and not public.is_admin()) then raise exception 'forbidden'; end if;
  if v_current = p_new_status then return true; end if;

  if v_current = 'SUBMITTED' and p_new_status = 'WITHDRAWN' and v_owner = auth.uid() then
    null; -- owner withdraws their own submitted case
  elsif public.is_admin() and (
       (v_current = 'SUBMITTED' and p_new_status in ('NEEDS_MORE_INFORMATION', 'CLOSED'))
    or (v_current in ('IN_REVIEW', 'REVIEWED', 'NEEDS_MORE_INFORMATION') and p_new_status = 'CLOSED')
    or (v_current in ('WITHDRAWN', 'CLOSED') and p_new_status = 'ARCHIVED')) then
    null; -- administrator workflow management
  else
    raise exception 'forbidden or invalid transition % → %', v_current, p_new_status;
  end if;

  update public.cases set case_status = p_new_status where id = p_case;
  insert into public.audit_events (case_id, event_type, actor_id, actor_role)
  values (p_case,
          case p_new_status
            when 'WITHDRAWN' then 'CASE_CLOSED'
            when 'ARCHIVED' then 'CASE_ARCHIVED'
            when 'NEEDS_MORE_INFORMATION' then 'MORE_INFORMATION_REQUESTED'
            else 'CASE_CLOSED' end,
          auth.uid(),
          case when v_owner = auth.uid() then 'citizen' else 'admin' end);
  return true;
end $$;


-- These definer helpers accept arbitrary user IDs. Keep them internal to
-- other definer functions, not externally callable profile/role oracles.
revoke execute on function public.current_role_of(uuid) from public, anon, authenticated;
revoke execute on function public.profile_active(uuid) from public, anon, authenticated;
