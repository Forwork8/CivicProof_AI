/** Admin-only full audit history (Phase 9/10): paginated, never public. */
import Link from 'next/link';
import { getAuthUser, getSupabaseServerClient, supabaseConfigured } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function AdminAuditPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  if (!supabaseConfigured()) return <main className="login-page"><div className="panel login-panel"><h1>Audit</h1><div className="notice">Not configured.</div></div></main>;
  const user = await getAuthUser();
  if (!user) return <main className="login-page"><div className="panel login-panel"><h1>Audit</h1><p>Sign in required. <Link href="/login?next=/admin/audit">Sign in</Link></p></div></main>;
  const supabase = await getSupabaseServerClient();
  const {data:activeProfile}=await supabase!.from('profiles').select('active').eq('user_id',user.id).maybeSingle();
  if(activeProfile?.active!==true) return <main className="login-page"><div className="panel login-panel"><div className="notice">Active authorized account required.</div></div></main>;
  const { data: roles } = await supabase!.from('role_assignments').select('role, revoked_at').eq('user_id',user.id);
  if (!(roles || []).some((r: { role: string; revoked_at: string | null }) => r.role === 'admin' && !r.revoked_at)) {
    return <main className="login-page"><div className="panel login-panel"><h1>Audit</h1><div className="notice">Administrator role required.</div></div></main>;
  }
  const { page } = await searchParams;
  const pageNum = Math.max(0, Number(page || 0));
  const { data: audit } = await supabase!
    .from('audit_events')
    .select('id, event_type, actor_role, occurred_at, case_id, event_hash, prev_hash')
    .order('occurred_at', { ascending: false })
    .range(pageNum * 30, pageNum * 30 + 29);
  return (
    <main className="login-page">
      <div className="panel login-panel">
        <h1>Case history (append-only, admin-only)</h1>
        <p className="microcopy">
          Each event carries a tamper-evident hash chain. The chain detects tampering by the
          application layer; it is NOT immutable against the database owner, and no blockchain-level
          security is claimed. History cannot be edited or deleted through the application.
        </p>
        <table>
          <thead>
            <tr>
              <th>Event</th>
              <th>Actor</th>
              <th>Case</th>
              <th>When</th>
              <th>Hash</th>
            </tr>
          </thead>
          <tbody>
            {(audit || []).map((e: { id: string; event_type: string; actor_role: string; case_id: string; occurred_at: string; event_hash: string }) => (
              <tr key={e.id}>
                <td>{e.event_type}</td>
                <td>{e.actor_role}</td>
                <td>
                  <Link href={`/admin/cases/${e.case_id}`}>{e.case_id.slice(0, 8)}…</Link>
                </td>
                <td>{new Date(e.occurred_at).toISOString().slice(0, 16)}</td>
                <td>{(e.event_hash || '').slice(0, 8)}…</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="microcopy">
          {pageNum > 0 && <Link href={`/admin/audit?page=${pageNum - 1}`}>← newer</Link>} ·{' '}
          <Link href={`/admin/audit?page=${pageNum + 1}`}>older →</Link> · <Link href="/admin">Overview</Link>
        </p>
      </div>
    </main>
  );
}
