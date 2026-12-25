/**
 * Reviewer workspace (Phase 9): only cases assigned to the signed-in
 * reviewer (RLS-enforced), the minimum information needed for review, and
 * append-only opinions. Reviewers cannot browse other citizens' histories.
 */
import Link from 'next/link';
import { getAuthUser, getSupabaseServerClient, supabaseConfigured } from '@/lib/supabase/server';
import ReviewerOpinion from '@/components/civic/reviewer-opinion';

export const dynamic = 'force-dynamic';

export default async function ReviewPage({searchParams}:{searchParams:Promise<{case?:string}>}) {
  if (!supabaseConfigured()) {
    return (
      <main className="login-page">
        <div className="panel login-panel">
          <h1>Reviewer workspace</h1>
          <div className="notice">
            <strong>Not configured.</strong> No reviewer workspace exists on this deployment. There
            is no mock queue and no invented case history.
          </div>
          <p className="microcopy">
            <Link href="/">← Back to the demonstration</Link>
          </p>
        </div>
      </main>
    );
  }
  const user = await getAuthUser();
  if (!user) {
    return (
      <main className="login-page">
        <div className="panel login-panel">
          <h1>Reviewer workspace</h1>
          <p className="microcopy">Sign in with a provisioned reviewer account.</p>
          <p>
            <Link className="button primary" href="/login?next=/review">Sign in</Link>
          </p>
        </div>
      </main>
    );
  }
  const supabase = await getSupabaseServerClient();
  const {data:activeProfile}=await supabase!.from('profiles').select('active').eq('user_id',user.id).maybeSingle();
  if(activeProfile?.active!==true) return <main className="login-page"><div className="panel login-panel"><div className="notice">Active authorized account required.</div></div></main>;
  const { data: roles } = await supabase!.from('role_assignments').select('role, revoked_at').eq('user_id',user.id);
  const isReviewer = (roles || []).some((r: { role: string; revoked_at: string | null }) => r.role === 'reviewer' && !r.revoked_at);
  if (!isReviewer) {
    return (
      <main className="login-page">
        <div className="panel login-panel">
          <h1>Reviewer workspace</h1>
          <div className="notice">
            This account does not hold the reviewer role. Reviewer access is provisioned by the team.
          </div>
          <p className="microcopy">
            <Link href="/account">Account</Link> · <Link href="/">Demonstration</Link>
          </p>
        </div>
      </main>
    );
  }

  const { data: queue } = await supabase!
    .from('review_requests')
    .select('id, case_id, review_reason, priority, status, requested_at, cases!inner(public_reference, case_status)')
    .eq('assigned_reviewer_id', user.id)
    .in('status', ['ASSIGNED', 'STARTED'])
    .in('cases.case_status',['SUBMITTED','IN_REVIEW','REVIEWED','NEEDS_MORE_INFORMATION'])
    .order('requested_at')
    .limit(20);

  // Detail for the first assigned case (scoped reads; RLS guarantees scope).
  let first: { caseId: string; findings: unknown[]; opinions: { id: string; outcome: string }[]; started: boolean } | null = null;
  if (queue && queue.length > 0) {
    const requested=(await searchParams).case;
    const entry = (queue.find(q=>q.case_id===requested)||queue[0]) as { case_id: string; status: string };
    const { data: findings } = await supabase!.from('case_findings').select('*').eq('case_id', entry.case_id).order('created_at');
    const { data: opinions } = await supabase!.from('review_opinions').select('id, review_outcome').eq('case_id', entry.case_id).order('created_at');
    first = {
      caseId: entry.case_id,
      findings: findings || [],
      opinions: (opinions || []).map((o: { id: string; review_outcome: string }) => ({ id: o.id, outcome: o.review_outcome })),
      started: entry.status === 'STARTED',
    };
  }

  return (
    <main className="login-page">
      <div className="panel login-panel">
        <h1>Reviewer workspace</h1>
        <p className="microcopy">
          You see only cases assigned to you. Opinions are internal preparation recommendations —
          never a government decision, and never a specialist verification of a rule.
        </p>
        {queue && queue.length > 0 ? (
          <div>
            <h3>Your queue</h3>
            <table>
              <thead>
                <tr>
                  <th>Case</th>
                  <th>Reason</th>
                  <th>Priority</th>
                  <th>Request state</th>
                  <th>Case state</th>
                </tr>
              </thead>
              <tbody>
                {queue.map((r: { id: string; case_id: string; review_reason: string; priority: string; status: string; cases: { public_reference: string; case_status: string } | { public_reference: string; case_status: string }[] }) => (
                  <tr key={r.id}>
                    <td><Link href={'/review?case='+encodeURIComponent(r.case_id)}>{(Array.isArray(r.cases)?r.cases[0]:r.cases)?.public_reference || 'Open case'}</Link></td>
                    <td>{r.review_reason}</td>
                    <td>{r.priority}</td>
                    <td>{r.status}</td>
                    <td>{(Array.isArray(r.cases)?r.cases[0]:r.cases)?.case_status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {first && (
              <>
                <h3>Redacted findings — {first.started ? 'review in progress' : 'not started'}</h3>
                <table>
                  <thead>
                    <tr>
                      <th>Type</th>
                      <th>Status</th>
                      <th>Confirmed</th>
                      <th>Safe summary</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(first.findings as { id: string; finding_type: string; comparison_status: string; confirmed: boolean; safe_summary: string }[]).map((finding) => (
                      <tr key={finding.id}>
                        <td>{finding.finding_type}</td>
                        <td>{finding.comparison_status}</td>
                        <td>{String(finding.confirmed)}</td>
                        <td>{finding.safe_summary}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <ReviewerOpinion caseId={first.caseId} started={first.started} existingOpinions={first.opinions} />
              </>
            )}
          </div>
        ) : (
          <div className="notice">No cases are assigned to you right now — a legitimate empty state.</div>
        )}
        <p className="microcopy">
          <Link href="/account">Account</Link> · <Link href="/">Demonstration</Link>
        </p>
      </div>
    </main>
  );
}
