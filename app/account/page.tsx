/**
 * Account page (Phase 4 closure, Prompt 06): verified server-side identity,
 * trusted role from role_assignments, the CITIZEN'S OWN case statuses and
 * permitted review outcomes, and sign-out. Never trusts client state or
 * user-editable metadata. When Supabase is unconfigured, the page says so
 * honestly and shows the illustrative fictional walkthrough instead of fake
 * data. Citizens see only their own cases (RLS-enforced in the database,
 * owner-scoped query here); full audit history stays admin-only.
 */
import { getAuthUser, getSupabaseServerClient, supabaseConfigured } from '@/lib/supabase/server';
import Link from 'next/link';
import SignOutButton from '@/components/civic/sign-out-button';

export const dynamic = 'force-dynamic';

const STATUS_LABEL: Record<string, string> = {
  SUBMITTED: 'Submitted — awaiting assignment',
  IN_REVIEW: 'A reviewer is examining the redacted findings',
  REVIEWED: 'A preparation opinion is available below',
  NEEDS_MORE_INFORMATION: 'The reviewer asked for more information',
  WITHDRAWN: 'Withdrawn by you',
  CLOSED: 'Closed',
  ARCHIVED: 'Archived after the retention window',
};

const OUTCOME_LABEL: Record<string, string> = {
  MORE_INFORMATION_REQUIRED: 'More information required',
  SOURCE_CLARIFICATION_RECOMMENDED: 'Clarify with the source office first',
  DOCUMENT_CORRECTION_REVIEW_RECOMMENDED: 'Document correction review recommended',
  INSUFFICIENT_EVIDENCE: 'Insufficient evidence for a preparation opinion',
  PREPARATION_GUIDANCE_REVIEWED: 'Preparation guidance reviewed and confirmed',
};

/** Illustrative walkthrough shown ONLY when the database is unconfigured —
 * clearly fictional, never presented as real stored data. */
function FictionalWalkthrough() {
  return (
    <div className="notice amber">
      <strong>Not configured — illustrative walkthrough.</strong>
      <p className="microcopy">
        No Supabase credentials exist on this deployment, so no real cases can be listed here. When the team
        provisions a staging project, this page will show each citizen their own cases. The authorized flow is:
      </p>
      <ol className="microcopy">
        <li>You submit a redacted fictional case from the workspace and consent is recorded.</li>
        <li>An administrator assigns an authorized reviewer.</li>
        <li>The reviewer examines the redacted findings and appends a preparation opinion.</li>
        <li>Every step is recorded in an append-only audit chain (verified against real PostgreSQL 16).</li>
        <li>You return here and see your own case status and the permitted outcome — nothing else, and never
          another citizen&apos;s case.</li>
      </ol>
    </div>
  );
}

export default async function AccountPage() {
  const configured = supabaseConfigured();
  const user = await getAuthUser();

  if (!configured) {
    return (
      <main className="login-page">
        <div className="panel login-panel">
          <h1>Account</h1>
          <div className="notice">
            <strong>Not configured.</strong> This deployment has no Supabase credentials. There is no
            account system here — the public synthetic demonstration runs without persistence, and no
            mock account is shown.
          </div>
          <FictionalWalkthrough />
          <p className="microcopy">
            <Link href="/">← Back to the demonstration</Link>
          </p>
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="login-page">
        <div className="panel login-panel">
          <h1>Account</h1>
          <p className="microcopy">You are not signed in.</p>
          <p>
            <Link className="button primary" href="/login">Sign in</Link>
          </p>
        </div>
      </main>
    );
  }

  const supabase = await getSupabaseServerClient();
  const { data: roles } = await supabase!
    .from('role_assignments')
    .select('role, assigned_at, revoked_at')
    .order('assigned_at');
  const activeRoles = (roles || []).filter((r: { revoked_at: string | null }) => !r.revoked_at);

  // The citizen's OWN cases (RLS already scopes this; owner-filter is the
  // explicit second boundary). Case statuses + permitted outcomes only —
  // never internal findings or other citizens' data.
  const { data: myCases } = await supabase!
    .from('cases')
    .select('public_reference, case_status, service, created_at, review_opinions(id, review_outcome, created_at, supersedes_opinion_id)')
    .eq('owner_id',user.id)
    .order('created_at', { ascending: false })
    .limit(10);

  const cases = (myCases || []).map((c) => {
    const opinions = (c.review_opinions || []) as Array<{ id:string; review_outcome: string; created_at: string; supersedes_opinion_id: string | null }>;
    // The CURRENT opinion is the latest one that no later opinion supersedes.
    const superseded = new Set(opinions.filter((o) => o.supersedes_opinion_id).map((o) => o.supersedes_opinion_id));
    const current = opinions.filter((o) => !superseded.has(o.id)).sort((a,b)=>b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id))[0] || null;
    return { ...c, currentOutcome: current };
  });

  return (
    <main className="login-page">
      <div className="panel login-panel">
        <h1>Account</h1>
        <p className="microcopy">
          Signed in as <strong>{user.email}</strong>
        </p>
        <p className="microcopy">
          Trusted roles (provisioned by the team, never self-assigned):{' '}
          <strong>{activeRoles.map((r: { role: string }) => r.role).join(', ') || 'citizen (default)'}</strong>
        </p>

        <h2 style={{ fontSize: '1.05rem', marginTop: '1.2rem' }}>Your review cases</h2>
        {cases.length === 0 ? (
          <p className="microcopy">
            You have not submitted any synthetic review case yet. Generate a review request from the workspace
            after confirming your findings.
          </p>
        ) : (
          <table className="case-table" style={{ width: '100%', fontSize: '0.85rem' }}>
            <thead>
              <tr>
                <th>Reference</th>
                <th>Status</th>
                <th>Permitted outcome</th>
              </tr>
            </thead>
            <tbody>
              {cases.map((c) => (
                <tr key={c.public_reference}>
                  <td>
                    <code>{c.public_reference}</code>
                    <br />
                    <small>{new Date(c.created_at).toLocaleDateString('en-GB')}</small>
                  </td>
                  <td>{STATUS_LABEL[c.case_status] || c.case_status}</td>
                  <td>
                    {c.currentOutcome
                      ? OUTCOME_LABEL[c.currentOutcome.review_outcome] || c.currentOutcome.review_outcome
                      : '— pending'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="microcopy">
          Outcomes are internal preparation recommendations by an authorized reviewer — never government
          decisions. Full internal history stays with the review team.
        </p>

        <SignOutButton />
        <p className="microcopy">
          <Link href="/admin">Admin workspace</Link> · <Link href="/review">Reviewer workspace</Link> · <Link href="/">Public demonstration</Link>
        </p>
      </div>
    </main>
  );
}
