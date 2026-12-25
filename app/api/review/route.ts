/**
 * Reviewer workflow API (Phase 8/14).
 *
 * GET  /api/review              — the caller's assigned review queue
 * POST /api/review {action}    — start | opinion (append or correction)
 *
 * Every action runs through the validated SQL workflow functions; the API
 * layer validates shapes and outcomes first. Reviewer opinions are internal
 * preparation recommendations — never government decisions.
 */
import { NextRequest, NextResponse } from 'next/server';
import { readWorkflowRequest, isUuid } from '@/lib/supabase/request-guard.mjs';
import { getAuthUser, getSupabaseServerClient, supabaseConfigured } from '@/lib/supabase/server';
import { redactForInference } from '@/lib/civic/privacy.mjs';
import { evidenceIndex } from '@/lib/civic/engine.mjs';
import { REVIEW_OUTCOMES } from '@/lib/supabase/authorization.mjs';

export async function GET() {
  if (!supabaseConfigured()) {
    return NextResponse.json({ error: 'Review workflows are not configured.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  }
  const supabase = await getSupabaseServerClient();
  const {data:profile}=await supabase!.from('profiles').select('active').eq('user_id',user.id).maybeSingle();
  const {data:roles}=await supabase!.from('role_assignments').select('role,revoked_at').eq('user_id',user.id);
  if(profile?.active!==true || !(roles||[]).some((r:{role:string;revoked_at:string|null})=>r.role==='reviewer'&&!r.revoked_at)) return NextResponse.json({error:'Active reviewer role required.'},{status:403,headers:{'Cache-Control':'no-store'}});
  const { data: queue, error } = await supabase!
    .from('review_requests')
    .select('id, case_id, review_reason, priority, status, requested_at, cases!inner(public_reference, case_status, service)')
    .eq('assigned_reviewer_id', user.id)
    .in('status', ['ASSIGNED', 'STARTED'])
    .in('cases.case_status',['SUBMITTED','IN_REVIEW','REVIEWED','NEEDS_MORE_INFORMATION'])
    .order('requested_at', { ascending: true })
    .limit(25);
  if (error) return NextResponse.json({ error: 'The queue could not be listed.' }, { status: 400 });
  return NextResponse.json({ queue: queue ?? [] }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: NextRequest) {
  if (!supabaseConfigured()) {
    return NextResponse.json({ error: 'Review workflows are not configured.' }, { status: 503 });
  }

  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  }
  const parsed = await readWorkflowRequest(request);
  if (!parsed.ok) return NextResponse.json({error:parsed.error},{status:parsed.status,headers:{'Cache-Control':'no-store'}});
  const body: Record<string, unknown> = parsed.body;
  const caseId = typeof body.case_id === 'string' ? body.case_id : '';
  if (!isUuid(caseId)) {
    return NextResponse.json({ error: 'A valid case reference is required.' }, { status: 400 });
  }
  const supabase = await getSupabaseServerClient();

  if (body.action === 'start') {
    const { error } = await supabase!.rpc('start_review', { p_case: caseId });
    if (error) {
      return NextResponse.json({ error: 'The review could not be started (not assigned to you, or invalid state).' }, { status: 409, headers: { 'Cache-Control': 'no-store' } });
    }
    return NextResponse.json({ status: 'IN_REVIEW' }, { headers: { 'Cache-Control': 'no-store' } });
  }

  if (body.action === 'opinion') {
    const outcome = String(body.outcome || '');
    if (!REVIEW_OUTCOMES.includes(outcome as never)) {
      return NextResponse.json({ error: 'Invalid review outcome.' }, { status: 400 });
    }
    const opinion = typeof body.opinion === 'string' ? body.opinion.trim() : '';
    const limitations = typeof body.limitations === 'string' ? body.limitations : body.limitations === undefined ? '' : null;
    if (!opinion || opinion.length>2000 || limitations === null || limitations.length>500 ||
      redactForInference(opinion+' '+limitations).total>0) return NextResponse.json({error:'Invalid opinion, limitations or identifier-like content.'},{status:400});
    const evidence = body.evidence_refs === undefined ? [] : body.evidence_refs;
    const registry = new Set(evidenceIndex().map((e:{evidenceId:string})=>e.evidenceId));
    if (!Array.isArray(evidence) || evidence.length>10 || evidence.some(e=>typeof e!=='string'||!registry.has(e))) return NextResponse.json({error:'Invalid evidence references.'},{status:400});
    if (body.supersedes_opinion_id !== undefined && body.supersedes_opinion_id !== null && !isUuid(body.supersedes_opinion_id)) return NextResponse.json({error:'Invalid correction reference.'},{status:400});
    const supersedes = body.supersedes_opinion_id ?? null;
    const { data: opinionId, error } = await supabase!.rpc('record_opinion', {
      p_case: caseId,
      p_outcome: outcome,
      p_opinion: opinion,
      p_evidence: evidence,
      p_limitations: limitations,
      p_supersedes: supersedes,
    });
    if (error) {
      return NextResponse.json({ error: 'The opinion could not be recorded (not your assigned in-review case).' }, { status: 409 });
    }
    return NextResponse.json(
      { opinion_id: opinionId, note: 'Internal preparation recommendation recorded. Not a government decision.' },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  return NextResponse.json({ error: 'Unsupported action.' }, { status: 400 });
}
