-- Hosted least-privilege ACL closure after workflow migration 0005.
-- Application writes are transactional RPCs; clients only require scoped SELECT.
revoke all on table public.profiles, public.role_assignments, public.cases,
  public.case_findings, public.review_requests, public.review_opinions,
  public.audit_events, public.consent_events from anon, authenticated;
grant select on table public.profiles, public.role_assignments, public.cases,
  public.case_findings, public.review_requests, public.review_opinions,
  public.audit_events, public.consent_events to authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.is_admin(), public.is_reviewer(),
  public.is_case_assigned_reviewer(uuid) from public, anon;
grant execute on function public.is_admin(), public.is_reviewer(),
  public.is_case_assigned_reviewer(uuid) to authenticated;
-- Duplicate consent policy has identical predicate.
drop policy if exists consent_owner_select_copy on public.consent_events;
-- Explicitly ensure role-scoped reads work even when default grants change.
grant usage on schema public to authenticated;
