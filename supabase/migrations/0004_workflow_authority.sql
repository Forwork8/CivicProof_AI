-- CivicProof AI — corrective workflow-authority migration (v2.6.2, Prompt 09 Task 5).
-- Target: Supabase PostgreSQL (applies after 0003_activation_gate.sql).
-- Verified against real PostgreSQL 16 (embedded) including the new negative
-- RLS tests; the hosted application remains BLOCKED without credentials and
-- honestly disabled until the mandatory authorization tests pass on the real
-- host.
--
-- MINIMAL by design: no redesign, no new tables, no column changes. It closes
-- the single remaining direct-write authorization gap verified in the
-- v2.6.2 review:
--
--  1. AUTHORITATIVE AUDIT EVENTS WERE DIRECTLY WRITABLE. The 0001
--     `audit_insert` policy allowed ANY case owner (and any assigned
--     reviewer or admin) to INSERT arbitrary audit_events rows — any
--     event_type (including REVIEWER_ASSIGNED or CASE_CLOSED), any
--     actor_role (including 'admin' and 'system') and arbitrary metadata —
--     directly into the tamper-evident chain. The v2.6.1 test setup itself
--     used a direct citizen insertion. Authoritative history is now written
--     ONLY by the validated SECURITY DEFINER workflow functions
--     (submit_case, assign_reviewer, start_review, record_opinion,
--     transition_case, archive_expired_cases) or the service role; NO RLS
--     policy grants audit INSERT to anyone. This is a deliberate behavior
--     change from 0001, made for a legitimate security requirement: the
--     claimed "controlled transactional workflows" now match the actual
--     authorization.
--     Case/finding/consent owner INSERT policies are unchanged: they are
--     schema-validated by CHECK constraints (finding types/statuses, review
--     reasons, service scope, synthetic-only) and never create authoritative
--     history rows.
--
--  2. SUSPENDED REVIEWER PROFILES. 0003 gated owner writes and the reviewer
--     ROLE, but a reviewer with an active role and a SUSPENDED profile could
--     still start reviews and record opinions. start_review(), record_opinion()
--     and the is_case_assigned_reviewer() helper now also require an active
--     profile — revoked-role OR suspended-profile both stop protected
--     operations.

-- ═══ 1. Audit events: no direct INSERT policy for ANY RLS role ═════════════
-- History is generated exclusively by the transactional workflow functions
-- (server-controlled identity: actor_id = auth.uid(), actor_role fixed per
-- function) or the service role. Citizens, reviewers and admins all lose
-- direct INSERT — an admin forging history by hand is exactly the threat
-- model the chain exists for.
drop policy if exists audit_insert on public.audit_events;
-- (no replacement policy — that is the fix; SELECT stays admin-only and no
--  update/delete policy exists for anyone, so audit_events is now fully
--  write-protected outside the workflow functions and the service role.)

-- ═══ 2. Reviewer paths require an ACTIVE profile, not just an active role ═
create or replace function public.is_case_assigned_reviewer(p_case uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1
      from public.review_requests rr
     where rr.case_id = p_case
       and rr.assigned_reviewer_id = auth.uid()
       and rr.status in ('ASSIGNED', 'STARTED')
       and exists (
         select 1 from public.role_assignments ra
          where ra.user_id = rr.assigned_reviewer_id
            and ra.role = 'reviewer'
            and ra.revoked_at is null
       )
       and public.profile_active(rr.assigned_reviewer_id)
  )
$$;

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
                                 where o.id = p_supersedes and o.case_id = p_case) then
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
