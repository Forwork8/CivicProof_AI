/**
 * Admin overview (Phase 9). Real database-derived counts only — no hardcoded
 * statistics, a legitimate empty state when no cases exist, and honest
 * "not configured" behavior. Full case history access is admin-only.
 */
import { getAuthUser, getSupabaseServerClient, supabaseConfigured } from '@/lib/supabase/server';
import Link from 'next/link';

export const dynamic = 'force-dynamic';

export default async function AdminPage() {
  if (!supabaseConfigured()) {
    return (
      <main className="login-page">
        <div className="panel login-panel">
          <h1>Admin workspace</h1>
          <div className="notice">
            <strong>Not configured.</strong> This deployment has no Supabase credentials: there is no
            admin workspace, no case database, and no mock dashboard. The public synthetic
            demonstration continues without persistence.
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
          <h1>Admin workspace</h1>
          <p className="microcopy">Sign in with an authorized administrator account.</p>
          <p>
            <Link className="button primary" href="/login?next=/admin">Sign in</Link>
          </p>
        </div>
      </main>
    );
  }
  const supabase = await getSupabaseServerClient();
  const {data:activeProfile}=await supabase!.from('profiles').select('active').eq('user_id',user.id).maybeSingle();
  if(activeProfile?.active!==true) return <main className="login-page"><div className="panel login-panel"><div className="notice">Active authorized account required.</div></div></main>;
  const { data: roles } = await supabase!.from('role_assignments').select('role, revoked_at').eq('user_id',user.id);
  const isAdmin = (roles || []).some((r: { role: string; revoked_at: string | null }) => r.role === 'admin' && !r.revoked_at);
  if (!isAdmin) {
    return (
      <main className="login-page">
        <div className="panel login-panel">
          <h1>Admin workspace</h1>
          <div className="notice">
            This account does not hold the administrator role. Roles are provisioned by the team and
            cannot be self-assigned.
          </div>
          <p className="microcopy">
            <Link href="/account">Account</Link> · <Link href="/">Demonstration</Link>
          </p>
        </div>
      </main>
    );
  }

  const { data: cases } = await supabase!.from('cases').select('case_status, public_reference');
  const { data: audit } = await supabase!
    .from('audit_events')
    .select('event_type, actor_role, occurred_at, case_id')
    .order('occurred_at', { ascending: false })
    .range(0, 9);
  const counts: Record<string, number> = {};
  for (const row of cases || []) counts[row.case_status] = (counts[row.case_status] || 0) + 1;

  return (
    <main className="login-page">
      <div className="panel login-panel">
        <h1>Admin workspace</h1>
        <p className="microcopy">
          All values below are read live from the case database. Synthetic demonstration cases only;
          nothing here is a government record.
        </p>
        <h3>Case counts</h3>
        {cases && cases.length > 0 ? (
          <table>
            <thead>
              <tr>
                <th>Status</th>
                <th>Cases</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(counts).map(([status, count]) => (
                <tr key={status}>
                  <td>{status}</td>
                  <td>{count}</td>
                </tr>
              ))}
              <tr>
                <td>
                  <strong>total</strong>
                </td>
                <td>
                  <strong>{cases.length}</strong>
                </td>
              </tr>
            </tbody>
          </table>
        ) : (
          <div className="notice">
            The database contains no cases yet — this is a legitimate empty state, not a failure.
            Submit a synthetic case from the citizen workspace or use the seed command.
          </div>
        )}
        <h3>Recent audit events (admin-only, append-only)</h3>
        {(audit || []).length > 0 ? (
          <table>
            <thead>
              <tr>
                <th>Event</th>
                <th>Actor role</th>
                <th>Case</th>
              </tr>
            </thead>
            <tbody>
              {(audit || []).map((e: { event_type: string; actor_role: string; case_id: string }, i: number) => (
                <tr key={i}>
                  <td>{e.event_type}</td>
                  <td>{e.actor_role}</td>
                  <td>
                    <Link href={`/admin/cases/${e.case_id}`}>{e.case_id.slice(0, 8)}…</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="microcopy">No audit events yet.</p>
        )}
        <p className="microcopy">
          <Link href="/admin/cases">All cases</Link> · <Link href="/admin/audit">Full audit history</Link> · <Link href="/admin/reviewers">Reviewers</Link> · <Link href="/review">Reviewer workspace</Link>
        </p>
      </div>
    </main>
  );
}
