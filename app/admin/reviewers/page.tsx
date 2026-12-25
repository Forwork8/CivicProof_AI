/** Admin reviewer management (Phase 9): provisioned reviewer accounts only. */
import Link from 'next/link';
import { getAuthUser, getSupabaseServerClient, supabaseConfigured } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function AdminReviewersPage() {
  if (!supabaseConfigured()) return <main className="login-page"><div className="panel login-panel"><h1>Reviewers</h1><div className="notice">Not configured.</div></div></main>;
  const user = await getAuthUser();
  if (!user) return <main className="login-page"><div className="panel login-panel"><h1>Reviewers</h1><p>Sign in required. <Link href="/login?next=/admin/reviewers">Sign in</Link></p></div></main>;
  const supabase = await getSupabaseServerClient();
  const {data:activeProfile}=await supabase!.from('profiles').select('active').eq('user_id',user.id).maybeSingle();
  if(activeProfile?.active!==true) return <main className="login-page"><div className="panel login-panel"><div className="notice">Active authorized account required.</div></div></main>;
  const { data: roles } = await supabase!.from('role_assignments').select('role, revoked_at').eq('user_id',user.id);
  if (!(roles || []).some((r: { role: string; revoked_at: string | null }) => r.role === 'admin' && !r.revoked_at)) {
    return <main className="login-page"><div className="panel login-panel"><h1>Reviewers</h1><div className="notice">Administrator role required.</div></div></main>;
  }
  const { data: reviewers } = await supabase!
    .from('role_assignments')
    .select('user_id, assigned_at, revoked_at, assigned_by, profiles(email)')
    .eq('role', 'reviewer')
    .order('assigned_at');
  return (
    <main className="login-page">
      <div className="panel login-panel">
        <h1>Provisioned reviewers</h1>
        <p className="microcopy">
          Reviewer accounts are provisioned individually through privileged operations; users can
          never become reviewers by themselves. Every assignment or revocation is recorded as an
          audit event.
        </p>
        {(reviewers || []).length === 0 ? (
          <div className="notice">No reviewer accounts are provisioned yet — a legitimate empty state.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Account</th>
                <th>Assigned</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {(reviewers || []).map((r: { user_id: string; assigned_at: string; revoked_at: string | null; profiles: { email: string }[] | null }) => (
                <tr key={r.user_id}>
                  <td>{(r.profiles?.[0]?.email) || r.user_id.slice(0, 8) + '…'}</td>
                  <td>{new Date(r.assigned_at).toISOString().slice(0, 16)}</td>
                  <td>{r.revoked_at ? `revoked ${new Date(r.revoked_at).toISOString().slice(0, 10)}` : 'active'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="microcopy">
          <Link href="/admin">← Overview</Link>
        </p>
      </div>
    </main>
  );
}
