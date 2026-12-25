/**
 * Admin API (Phase 9/14).
 *
 * GET  /api/admin                 — overview counts + recent audit events
 * POST /api/admin {action}        — assign | close | archive
 *
 * Admin-only in BOTH layers: the API verifies the caller's trusted role, and
 * the database enforces it again inside the workflow functions. Full case
 * history is admin-only; nothing here is ever publicly cached.
 */
import { NextRequest, NextResponse } from 'next/server';
import { readWorkflowRequest, isUuid } from '@/lib/supabase/request-guard.mjs';
import { getAuthUser, getSupabaseServerClient, supabaseConfigured } from '@/lib/supabase/server';

async function requireAdmin(): Promise<{ ok: boolean }> {
  const user = await getAuthUser();
  if (!user) return { ok: false };
  const supabase = await getSupabaseServerClient();
  const { data } = await supabase!
    .from('role_assignments')
    .select('role, revoked_at')
    .eq('user_id', user.id);
  const {data:profile} = await supabase!.from('profiles').select('active').eq('user_id',user.id).maybeSingle();
  const isAdmin = profile?.active === true && (data || []).some((r: { role: string; revoked_at: string | null }) => r.role === 'admin' && !r.revoked_at);
  return { ok: isAdmin };
}

export async function GET() {
  if (!supabaseConfigured()) {
    return NextResponse.json({ error: 'Review workflows are not configured.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
  const guard = await requireAdmin();
  if (!guard.ok) {
    return NextResponse.json({ error: 'Administrator access required.' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }
  const supabase = await getSupabaseServerClient();
  const { data: cases,error:casesError } = await supabase!.from('cases').select('case_status');
  const { data: audit,error:auditError } = await supabase!
    .from('audit_events')
    .select('event_type, actor_role, occurred_at, event_metadata, case_id')
    .order('occurred_at', { ascending: false })
    .range(0, 9);
  if(casesError || auditError) return NextResponse.json({error:'Review overview unavailable.'},{status:503,headers:{'Cache-Control':'no-store'}});
  const counts: Record<string, number> = {};
  for (const row of cases || []) counts[row.case_status] = (counts[row.case_status] || 0) + 1;
  return NextResponse.json(
    {
      total: (cases || []).length,
      counts,
      turnaround: null, // measured only when review timestamps exist; never invented
      recentAudit: audit || [],
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function POST(request: NextRequest) {
  if (!supabaseConfigured()) {
    return NextResponse.json({ error: 'Review workflows are not configured.' }, { status: 503 });
  }

  const guard = await requireAdmin();
  if (!guard.ok) {
    return NextResponse.json({ error: 'Administrator access required.' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }
  const parsed = await readWorkflowRequest(request);
  if (!parsed.ok) return NextResponse.json({error:parsed.error},{status:parsed.status,headers:{'Cache-Control':'no-store'}});
  const body: Record<string, unknown> = parsed.body;
  const caseId = typeof body.case_id === 'string' ? body.case_id : '';
  if (!isUuid(caseId)) {
    return NextResponse.json({ error: 'A valid case reference is required.' }, { status: 400 });
  }
  const supabase = await getSupabaseServerClient();

  if (body.action === 'assign') {
    const reviewerId = typeof body.reviewer_id === 'string' ? body.reviewer_id : '';
    if (!isUuid(reviewerId)) {
      return NextResponse.json({ error: 'A provisioned reviewer is required.' }, { status: 400 });
    }
    const priority = ['low', 'normal', 'high'].includes(String(body.priority)) ? String(body.priority) : 'normal';
    const { data: requestId, error } = await supabase!.rpc('assign_reviewer', {
      p_case: caseId,
      p_reviewer: reviewerId,
      p_priority: priority,
    });
    if (error) {
      return NextResponse.json({ error: 'The reviewer could not be assigned (invalid reviewer or state).' }, { status: 409 });
    }
    return NextResponse.json({ request_id: requestId }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
  }

  if (body.action === 'close' || body.action === 'archive') {
    const { error } = await supabase!.rpc('transition_case', {
      p_case: caseId,
      p_new_status: body.action === 'close' ? 'CLOSED' : 'ARCHIVED',
    });
    if (error) {
      return NextResponse.json({ error: 'Invalid state transition for this case.' }, { status: 409 });
    }
    return NextResponse.json({ status: body.action === 'close' ? 'CLOSED' : 'ARCHIVED' }, { headers: { 'Cache-Control': 'no-store' } });
  }

  return NextResponse.json({ error: 'Unsupported action.' }, { status: 400 });
}
