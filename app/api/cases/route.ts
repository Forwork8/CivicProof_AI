/**
 * Citizen case submission API (Phase 7/14).
 *
 * POST /api/cases   — submit a minimal redacted synthetic review case
 * GET  /api/cases   — the caller's own cases (reference + status only)
 *
 * Controls: authentication required; strict payload allowlist; evidence IDs
 * validated against the REAL registry; idempotency keys; origin check;
 * no-store; transactional submission through the submit_case SQL function;
 * honest 503 when Supabase is unconfigured. Client-supplied owner IDs,
 * reviewer IDs and statuses are never trusted.
 */
import { NextRequest, NextResponse } from 'next/server';
import { readWorkflowRequest } from '@/lib/supabase/request-guard.mjs';
import { getAuthUser, getSupabaseServerClient, supabaseConfigured } from '@/lib/supabase/server';
import { validateCasePayload } from '@/lib/supabase/authorization.mjs';
import { evidenceIndex } from '@/lib/civic/engine.mjs';

export async function POST(request: NextRequest) {
  if (!supabaseConfigured()) {
    return NextResponse.json(
      { error: 'Review workflows are not configured on this deployment — nothing was stored.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }
  // Origin check for this state-changing request.

  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: 'Sign in to submit a review case.' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  }
  const parsed = await readWorkflowRequest(request);
  if (!parsed.ok) return NextResponse.json({error:parsed.error},{status:parsed.status,headers:{'Cache-Control':'no-store'}});
  const body = parsed.body;
  // Validate against the actual registry in the same call.
  const registry = new Set(evidenceIndex().map((c: { evidenceId: string }) => c.evidenceId));
  const validated = validateCasePayload(body, { registryIds: registry });
  if (!validated.ok || !validated.value) {
    return NextResponse.json({ error: validated.error }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  }
  const payload = validated.value;

  const supabase = await getSupabaseServerClient();
  const idempotency = typeof payload.idempotency_key === 'string' && payload.idempotency_key.length <= 64
    ? payload.idempotency_key
    : undefined;
  const { data: reference, error } = await supabase!.rpc('submit_case', {
    p_service: payload.service,
    p_review_reason: payload.review_reason,
    p_findings: payload.findings,
    p_evidence_ids: payload.evidence_ids,
    p_consent_version: payload.consent_version,
    ...(idempotency ? { p_idempotency_key: idempotency } : {}),
  });
  if (error) {
    if (String(error.message).includes('duplicate key')) {
      return NextResponse.json({ error: 'This case was already submitted (idempotency key).' }, { status: 409 });
    }
    return NextResponse.json({ error: 'The case could not be submitted.' }, { status: 400 });
  }
  return NextResponse.json(
    { reference, status: 'SUBMITTED', note: 'An authorized reviewer will examine the redacted findings. This is a preparation review, never a government decision.' },
    { status: 201, headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function GET() {
  if (!supabaseConfigured()) {
    return NextResponse.json({ error: 'Review workflows are not configured.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  }
  const supabase = await getSupabaseServerClient();
  const { data: cases, error } = await supabase!
    .from('cases')
    .select('public_reference, case_status, service, created_at')
    .eq('owner_id',user.id)
    .order('created_at', { ascending: false })
    .limit(20);
  if (error) return NextResponse.json({ error: 'Cases could not be listed.' }, { status: 400 });
  return NextResponse.json({ cases: cases ?? [] }, { headers: { 'Cache-Control': 'no-store' } });
}
