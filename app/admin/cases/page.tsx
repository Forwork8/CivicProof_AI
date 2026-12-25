/** Admin case list (Phase 9): redacted columns only, paginated. */
import Link from 'next/link';
import { getAuthUser, getSupabaseServerClient, supabaseConfigured } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function AdminCasesPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  if (!supabaseConfigured()) return <main className="login-page"><div className="panel login-panel"><h1>Cases</h1><div className="notice">Not configured.</div><p className="microcopy"><Link href="/">← Back</Link></p></div></main>;
  const user = await getAuthUser();
  if (!user) return <main className="login-page"><div className="panel login-panel"><h1>Cases</h1><p>Sign in required. <Link href="/login?next=/admin/cases">Sign in</Link></p></div></main>;
  const supabase = await getSupabaseServerClient();
  const {data:activeProfile}=await supabase!.from('profiles').select('active').eq('user_id',user.id).maybeSingle();
  if(activeProfile?.active!==true) return <main className="login-page"><div className="panel login-panel"><div className="notice">Active authorized account required.</div></div></main>;
  const { data: roles } = await supabase!.from('role_assignments').select('role, revoked_at').eq('user_id',user.id);
  if (!(roles || []).some((r: { role: string; revoked_at: string | null }) => r.role === 'admin' && !r.revoked_at)) {
    return <main className="login-page"><div className="panel login-panel"><h1>Cases</h1><div className="notice">Administrator role required.</div></div></main>;
  }
  const { page } = await searchParams;
  const parsedPage=Number(page||0);
  const pageNum=Number.isSafeInteger(parsedPage)&&parsedPage>=0?Math.min(parsedPage,10000):0;
  const { data: cases } = await supabase!
    .from('cases')
    .select('id, public_reference, service, case_status, created_at, retention_until')
    .order('created_at', { ascending: false })
    .range(pageNum * 20, pageNum * 20 + 19);
  return (
    <main className="login-page">
      <div className="panel login-panel">
        <h1>Cases (page {pageNum + 1})</h1>
        <table>
          <thead>
            <tr>
              <th>Reference</th>
              <th>Service</th>
              <th>Status</th>
              <th>Created</th>
              <th>Retention until</th>
            </tr>
          </thead>
          <tbody>
            {(cases || []).map((c: { id: string; public_reference: string; service: string; case_status: string; created_at: string; retention_until: string }) => (
              <tr key={c.id}>
                <td>
                  <Link href={`/admin/cases/${c.id}`}>{c.public_reference}</Link>
                </td>
                <td>{c.service}</td>
                <td>{c.case_status}</td>
                <td>{new Date(c.created_at).toISOString().slice(0, 16)}</td>
                <td>{new Date(c.retention_until).toISOString().slice(0, 10)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="microcopy">
          {pageNum > 0 && <Link href={`/admin/cases?page=${pageNum - 1}`}>← newer</Link>} ·{' '}
          <Link href={`/admin/cases?page=${pageNum + 1}`}>older →</Link> · <Link href="/admin">Overview</Link>
        </p>
      </div>
    </main>
  );
}
