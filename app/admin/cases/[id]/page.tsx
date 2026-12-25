/**
 * Admin case detail (Phase 9): redacted findings, evidence references, review
 * workflow status, previous opinions, append-only events, and workflow
 * actions. No identity documents exist anywhere in this system to display.
 */
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getAuthUser, getSupabaseServerClient, supabaseConfigured } from '@/lib/supabase/server';
import AdminActions from '@/components/civic/admin-actions';

export const dynamic = 'force-dynamic';

export default async function AdminCaseDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!supabaseConfigured()) return <main className="login-page"><div className="panel login-panel"><h1>Case</h1><div className="notice">Not configured.</div></div></main>;
  const user = await getAuthUser();
  if (!user) return <main className="login-page"><div className="panel login-panel"><h1>Case</h1><p>Sign in required. <Link href={`/login?next=/admin/cases/${id}`}>Sign in</Link></p></div></main>;
  const supabase = await getSupabaseServerClient();
  const {data:activeProfile}=await supabase!.from('profiles').select('active').eq('user_id',user.id).maybeSingle();
  if(activeProfile?.active!==true) return <main className="login-page"><div className="panel login-panel"><div className="notice">Active authorized account required.</div></div></main>;
  const { data: roleRows } = await supabase!.from('role_assignments').select('role, revoked_at').eq('user_id',user.id);
  if (!(roleRows || []).some((r: { role: string; revoked_at: string | null }) => r.role === 'admin' && !r.revoked_at)) {
    return <main className="login-page"><div className="panel login-panel"><h1>Case</h1><div className="notice">Administrator role required.</div></div></main>;
  }

  const { data: kase } = await supabase!.from('cases').select('*').eq('id', id).single();
  if (!kase) notFound();
  const { data: findings } = await supabase!.from('case_findings').select('*').eq('case_id', id).order('created_at');
  const { data: requests } = await supabase!.from('review_requests').select('*').eq('case_id', id).order('requested_at');
  const { data: opinions } = await supabase!.from('review_opinions').select('*').eq('case_id', id).order('created_at');
  const { data: audit } = await supabase!.from('audit_events').select('*').eq('case_id', id).order('occurred_at');
  const { data: reviewers } = await supabase!
    .from('role_assignments')
    .select('user_id, revoked_at, profiles(email)')
    .eq('role', 'reviewer');

  return (
    <main className="login-page">
      <div className="panel login-panel">
        <h1>Case {kase.public_reference}</h1>
        <p className="microcopy">
          {kase.service} · status <strong>{kase.case_status}</strong> · submitted{' '}
          {new Date(kase.created_at).toISOString().slice(0, 16)} · retention until{' '}
          {new Date(kase.retention_until).toISOString().slice(0, 10)} · synthetic-only
        </p>

        <h3>Redacted structured findings</h3>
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
            {(findings || []).map((f: { id: string; finding_type: string; comparison_status: string; confirmed: boolean; safe_summary: string }) => (
              <tr key={f.id}>
                <td>{f.finding_type}</td>
                <td>{f.comparison_status}</td>
                <td>{String(f.confirmed)}</td>
                <td>{f.safe_summary}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <h3>Review workflow</h3>
        {(requests || []).map((r: { id: string; review_reason: string; priority: string; status: string; assigned_at: string | null }) => (
          <p className="microcopy" key={r.id}>
            {r.review_reason} · priority {r.priority} · request {r.status}
            {r.assigned_at ? ` · assigned ${new Date(r.assigned_at).toISOString().slice(0, 16)}` : ''}
          </p>
        ))}

        <h3>Opinions (append-only — corrections are new entries)</h3>
        {(opinions || []).length === 0 ? (
          <p className="microcopy">No reviewer opinions yet.</p>
        ) : (
          (opinions || []).map((o: { id: string; review_outcome: string; opinion_text: string; limitations: string; supersedes_opinion_id: string | null; created_at: string }) => (
            <div className="finding" key={o.id}>
              <strong>{o.review_outcome}</strong>
              {o.supersedes_opinion_id ? <em> (supersedes {o.supersedes_opinion_id.slice(0, 8)}…)</em> : null}
              <p className="microcopy">{o.opinion_text}</p>
              {o.limitations ? <p className="microcopy">Limitations: {o.limitations}</p> : null}
              <p className="microcopy">Internal preparation recommendation — not a government decision.</p>
            </div>
          ))
        )}

        <h3>Append-only case events</h3>
        <table>
          <thead>
            <tr>
              <th>Event</th>
              <th>Actor</th>
              <th>When</th>
              <th>Chain</th>
            </tr>
          </thead>
          <tbody>
            {(audit || []).map((e: { id: string; event_type: string; actor_role: string; occurred_at: string; event_hash: string }) => (
              <tr key={e.id}>
                <td>{e.event_type}</td>
                <td>{e.actor_role}</td>
                <td>{new Date(e.occurred_at).toISOString().slice(0, 16)}</td>
                <td title={e.event_hash || ''}>{(e.event_hash || '').slice(0, 8)}…</td>
              </tr>
            ))}
          </tbody>
        </table>

        <AdminActions
          caseId={id}
          reviewers={(reviewers || [])
            .filter((r: { revoked_at: string | null }) => !r.revoked_at)
            .map((r: { user_id: string; profiles: { email: string }[] | null }) => ({
              user_id: r.user_id,
              email: r.profiles?.[0]?.email ?? null,
            }))}
        />
        <p className="microcopy">
          <Link href="/admin/cases">← All cases</Link>
        </p>
      </div>
    </main>
  );
}
