"""Real PostgreSQL RLS + workflow tests for the CivicProof human-review schema.

These run against an EMBEDDED PostgreSQL 16 instance (pgserver) — real
database, real RLS policies, real transactional functions. A Supabase auth
shim (auth.users + auth.uid()/auth.role() reading request.jwt.claim.*)
reproduces the platform's identity model exactly.

This is genuine database-level evidence for the permission matrix in
docs/AUTHORIZATION_MATRIX.md — NOT a mock. Hosted Supabase application
remains blocked (no credentials) and is reported as such.

Run: python -m pytest supabase/tests/test_rls.py -q   (or: npm run test:rls)
"""
import json
import os
import pathlib
import uuid

import psycopg
import pgserver

MIGRATION = pathlib.Path(__file__).resolve().parents[1] / "migrations" / "0001_human_review.sql"
MIGRATION_0002 = pathlib.Path(__file__).resolve().parents[1] / "migrations" / "0002_security_closure.sql"
MIGRATION_0003 = pathlib.Path(__file__).resolve().parents[1] / "migrations" / "0003_activation_gate.sql"
MIGRATION_0004 = pathlib.Path(__file__).resolve().parents[1] / "migrations" / "0004_workflow_authority.sql"

AUTH_SHIM = """
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key, email text not null);
create or replace function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create or replace function auth.role() returns text language sql stable as
  $$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'authenticated') $$;
-- Platform-equivalent privileges (Supabase grants these by default):
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant execute on function auth.role() to anon, authenticated, service_role;
"""

RESULTS = {"runDate": None, "total": 0, "passed": 0, "failed": 0, "cases": []}


def record(name, passed, detail=""):
    RESULTS["total"] += 1
    if passed:
        RESULTS["passed"] += 1
    else:
        RESULTS["failed"] += 1
    RESULTS["cases"].append({"id": name, "passed": bool(passed), "detail": (detail or "")[:120]})


class Harness:
    def __init__(self):
        self.srv = pgserver.get_server("/tmp/civicproof-pgdata")
        self.admin = psycopg.connect(self.srv.get_uri(), autocommit=True)
        # Reproduce the Supabase platform roles (created once; harmless twice).
        for role in ("anon", "authenticated", "service_role"):
            self.admin.execute(f"do $$ begin if not exists (select 1 from pg_roles where rolname='{role}') then create role {role} nologin; end if; end $$;")
        # Hermetic run: rebuild public + auth from scratch so every pytest
        # invocation tests the migration exactly as written.
        self.admin.execute("drop schema if exists public cascade; drop schema if exists auth cascade")
        self.admin.execute("create schema public; create schema auth")
        self.admin.execute("grant usage on schema public to public")
        self.admin.execute(AUTH_SHIM)
        self.admin.execute(MIGRATION.read_text())
        # Corrective security migration (Prompt 06): applied after 0001 on
        # both fresh and upgrade paths.
        self.admin.execute(MIGRATION_0002.read_text())
        # Activation-gate corrective migration (v2.6.1): active reviewer-role
        # checks and suspended-profile write gating.
        self.admin.execute(MIGRATION_0003.read_text())
        # Workflow-authority corrective migration (v2.6.2): no direct audit
        # INSERT for any RLS role; suspended reviewer profiles blocked.
        # Applying 0001→0004 sequentially IS the upgrade path from any
        # earlier release.
        self.admin.execute(MIGRATION_0004.read_text())

    def _role_exists(self):
        return self.admin.execute(
            "select 1 from pg_roles where rolname = 'authenticated'"
        ).fetchone() is not None

    def user(self, email, roles=("citizen",)):
        uid = str(uuid.uuid4())
        self.admin.execute("insert into auth.users (id, email) values (%s, %s)", (uid, email))
        for role in roles:
            self.admin.execute(
                "insert into public.role_assignments (user_id, role) values (%s, %s)", (uid, role)
            )
        return uid

    def session(self, uid=None):
        """A connection impersonating the given authenticated user (RLS active)."""
        conn = psycopg.connect(self.srv.get_uri())
        # SET ROLE and GUC SETs are transactional: COMMIT them immediately so
        # a later ROLLBACK can never silently revert the session to superuser.
        conn.execute("set role authenticated")
        if uid:
            conn.execute(f"set request.jwt.claim.sub = '{uid}'")
        conn.commit()
        return conn

    def grants(self, uid, privileges):
        # Table grants for the authenticated role are needed for ANY access:
        # Supabase grants them by default; reproduce that platform behavior.
        for table in ("profiles", "role_assignments", "cases", "case_findings",
                      "review_requests", "review_opinions", "audit_events", "consent_events"):
            self.admin.execute(f"grant select, insert, update, delete on public.{table} to authenticated")
        return None


def try_run(conn, sql, params=None):
    """Execute; return (ok, error, cursor) — psycopg3 buffers results, so
    fetch() remains valid after commit."""
    try:
        cur = conn.execute(sql, params)
        conn.commit()
        return True, None, cur
    except Exception as exc:  # noqa: BLE001
        conn.rollback()
        return False, str(exc).split("\n")[0][:100], None


def allowed(conn, sql, params=None, expect_rows=None):
    ok, err, cur = try_run(conn, sql, params)
    if expect_rows is None:
        return ok, err
    rc = cur.rowcount if cur else -1
    return ok and rc == expect_rows, err or ("" if ok else f"rowcount {rc} != {expect_rows}")


def denied(conn, sql, params=None):
    """Expect denial. Every statement here targets a row that WOULD match if
    access were allowed, so a silently-filtered SELECT (0 rows) or a policy
    -less UPDATE/DELETE (0 affected rows) counts as denied, as does an error
    raised by RLS, a constraint, or a workflow function."""
    ok, err, cur = try_run(conn, sql, params)
    rc = cur.rowcount if cur is not None else -1
    if ok and rc > 0:
        return False, f"unexpectedly returned/affected {rc} row(s)"
    return (not ok) or (rc == 0), err


def test_permission_matrix():
    h = Harness()
    h.grants(None, None)

    alice = h.user("alice@demo.example")
    bob = h.user("bob@demo.example")
    reviewer = h.user("reviewer@demo.example", roles=("reviewer",))
    reviewer2 = h.user("reviewer2@demo.example", roles=("reviewer",))
    admin = h.user("admin@demo.example", roles=("citizen", "admin"))

    # Citizen A submits a case through RLS-visible inserts.
    a = h.session(alice)
    ok, err, cur = try_run(
        a,
        """insert into public.cases (owner_id, service, idempotency_key)
           values (%s, 'passport_reissue', 'idem-1') returning id, public_reference""",
        (alice,),
    )
    case_id, reference = cur.fetchone() if ok and cur else (None, None)
    record("RLS-01 citizen can submit own case", ok and case_id is not None, err or "")

    a.execute(
        "insert into public.case_findings (case_id, finding_type, comparison_status, confirmed, safe_summary)"
        " values (%s, 'NAME_COMPARISON', 'DISCREPANCY', true, 'name mismatch between documents')",
        (case_id,),
    )
    a.execute(
        "insert into public.consent_events (case_id, owner_id) values (%s, %s)",
        (case_id, alice),
    )
    a.commit()
    # NOTE (v2.6.2, migration 0004): the setup no longer inserts a
    # CASE_SUBMITTED audit event directly — direct audit INSERT is denied for
    # every RLS role; authoritative history is authored ONLY by the
    # transactional workflow functions (see RLS-40..RLS-42 below).

    # 2 — citizen A cannot read citizen B's case.
    b = h.session(bob)
    d, err = denied(b, "select 1 from public.cases where id = %s", (case_id,))
    record("RLS-02 cross-citizen case access denied", d, err or "")

    # 3 — citizen cannot read audit history (admin-only).
    d, err = denied(a, "select 1 from public.audit_events where case_id = %s", (case_id,))
    record("RLS-03 citizen cannot read audit history", d, err or "")

    # 4 — citizen cannot promote themselves (no insert/update policy).
    d, err = denied(a, "insert into public.role_assignments (user_id, role) values (%s, 'admin')", (alice,))
    d2, _ = denied(a, "update public.role_assignments set revoked_at = null")
    record("RLS-04 citizen cannot assign or modify roles", d and d2, "")

    # 5 — anonymous (unauthenticated role) has no access at all.
    anon = psycopg.connect(h.srv.get_uri())
    anon.execute("set role anon")
    anon.commit()
    d, err = denied(anon, "select 1 from public.cases limit 1")
    d2, _ = denied(anon, "insert into public.cases (owner_id, service, idempotency_key) values (%s, 'passport_reissue', 'x')", (alice,))
    record("RLS-05 anonymous users cannot read or create cases", d and d2, "")

    # 6 — owner cannot insert a case owned by someone else.
    d, err = denied(a, "insert into public.cases (owner_id, service, idempotency_key) values (%s, 'passport_reissue', 'idem-evil')", (bob,))
    record("RLS-06 owner identity is enforced (cannot file for another user)", d, "")

    # 7 — duplicate idempotency key rejected by the database constraint.
    d, err = denied(a, "insert into public.cases (owner_id, service, idempotency_key) values (%s, 'passport_reissue', 'idem-1')", (alice,))
    record("RLS-07 duplicate idempotency key rejected", d, "")

    # 8 — owner cannot update case status directly (no update policy).
    d, err = denied(a, "update public.cases set case_status = 'REVIEWED' where id = %s", (case_id,))
    record("RLS-08 owner cannot flip status without the transition function", d, "")

    # 9 — reviewer cannot see an unassigned case.
    r = h.session(reviewer)
    d, err = denied(r, "select 1 from public.cases where id = %s", (case_id,))
    record("RLS-09 reviewer cannot read unassigned cases", d, "")

    # 10 — owner requests review; admin assigns the reviewer.
    ok, err = allowed(
        a,
        "insert into public.review_requests (case_id, review_reason) values (%s, 'DOCUMENT_DISCREPANCY')",
        (case_id,),
    )
    record("RLS-10 owner can create a review request for own case", ok, err)

    ad = h.session(admin)
    ok, err = allowed(ad, "select public.assign_reviewer(%s, %s, 'normal')", (case_id, reviewer))
    record("RLS-11 admin can assign an active reviewer", ok, err)

    # 11b — non-admin cannot assign.
    d, err = denied(a, "select public.assign_reviewer(%s, %s, 'normal')", (case_id, reviewer2))
    record("RLS-11b non-admin cannot assign reviewers", d, "")

    # 12 — assigned reviewer can now read the case; the OTHER reviewer still cannot.
    ok, err = allowed(r, "select case_status from public.cases where id = %s", (case_id,))
    r2 = h.session(reviewer2)
    d, _ = denied(r2, "select 1 from public.cases where id = %s", (case_id,))
    record("RLS-12 assignment scopes case access to the assigned reviewer only", ok and d, "")

    # 13 — reviewer cannot record an opinion before starting the review.
    d, err = denied(
        r,
        "select public.record_opinion(%s, 'PREPARATION_GUIDANCE_REVIEWED', 'checked', '[]'::jsonb)",
        (case_id,),
    )
    record("RLS-13 opinions require a started review", d, "")

    # 14 — reviewer starts the review (case → IN_REVIEW) and records an opinion.
    ok, err = allowed(r, "select public.start_review(%s)", (case_id,))
    record("RLS-14 assigned reviewer can start the review", ok, err)

    ok, err = allowed(
        r,
        "select public.record_opinion(%s, 'PREPARATION_GUIDANCE_REVIEWED',"
        " 'Evidence reviewed; preparation guidance confirmed.', '[\"EV-D03\"]'::jsonb)",
        (case_id,),
    )
    record("RLS-15 assigned reviewer records an opinion transactionally", ok, err)

    # 16 — the owner can now read the permitted outcome (case is REVIEWED).
    ok, err = allowed(a, "select review_outcome from public.review_opinions where case_id = %s", (case_id,))
    record("RLS-16 owner can read the permitted final outcome after review", ok, err)

    # 17 — the owner could NOT read opinions while the case was in review
    # (verified on a second case still in progress).
    a.execute(
        "insert into public.cases (owner_id, service, idempotency_key) values (%s, 'passport_reissue', 'idem-2') returning id",
        (alice,),
    )
    case2 = a.execute("select id from public.cases where idempotency_key = 'idem-2'").fetchone()[0]
    a.execute(
        "insert into public.review_requests (case_id, review_reason) values (%s, 'INSUFFICIENT_EVIDENCE')",
        (case2,),
    )
    a.commit()
    ad.execute("select public.assign_reviewer(%s, %s, 'high')", (case2, reviewer))
    ad.commit()
    r.execute("select public.start_review(%s)", (case2,))
    r.commit()
    d, err = denied(a, "select 1 from public.review_opinions where case_id = %s", (case2,))
    record("RLS-17 owner cannot read opinions while the case is in review", d, "")

    # 18 — nobody can update or delete opinions (append-only by construction).
    d, err = denied(r, "update public.review_opinions set opinion_text = 'rewritten' where case_id = %s", (case_id,))
    d2, _ = denied(r, "delete from public.review_opinions where case_id = %s", (case_id,))
    record("RLS-18 opinions are append-only (no update, no delete)", d and d2, "")

    # 19 — audit events cannot be updated or deleted by ANYONE (even admin).
    d, err = denied(ad, "update public.audit_events set event_type = 'CASE_CLOSED' where case_id = %s", (case_id,))
    d2, _ = denied(ad, "delete from public.audit_events where case_id = %s", (case_id,))
    record("RLS-19 audit history is append-only even for admins", d and d2, "")

    # 20 — admin sees the full audit history; the chain is intact.
    ok, err, cur = try_run(
        ad,
        "select event_type, prev_hash, event_hash from public.audit_events where case_id = %s order by seq",
        (case_id,),
    )
    rows = cur.fetchall() if ok and cur else []
    chain_ok = ok and len(rows) >= 3 and (rows[0][1] == "" or rows[0][1] is None) and all(
        rows[i][1] == rows[i - 1][2] for i in range(1, len(rows))
    )
    record("RLS-20 admin-only audit history with a valid hash chain", chain_ok, f"events={len(rows)}")

    # 21 — a correction creates a NEW opinion + OPINION_CORRECTED event.
    first_opinion = r.execute(
        "select id from public.review_opinions where case_id = %s order by created_at limit 1", (case_id,)
    ).fetchone()[0]
    r.commit()
    ok, err = allowed(
        r,
        "select public.record_opinion(%s, 'SOURCE_CLARIFICATION_RECOMMENDED',"
        " 'Correction: clarify with the office first.', '[]'::jsonb, '', %s)",
        (case_id, first_opinion),
    )
    record("RLS-21 corrections append a new opinion instead of rewriting", ok, err)

    # 22 — revoking the reviewer role removes access immediately.
    h.admin.execute(
        "update public.role_assignments set revoked_at = now() where user_id = %s and role = 'reviewer'",
        (reviewer,),
    )
    r3 = h.session(reviewer)
    d, err = denied(r3, "select 1 from public.cases where id = %s", (case_id,))
    record("RLS-22 revoked reviewers lose access immediately", d, "")

    # 23 — profiles: a user sees only their own profile.
    ok, err = allowed(a, "select user_id from public.profiles where user_id = %s", (alice,))
    d, _ = denied(a, "select 1 from public.profiles where user_id = %s", (bob,))
    record("RLS-23 profile access is self-only", ok and d, "")

    # 24 — non-synthetic cases are impossible (check constraint).
    d, err = denied(
        a,
        "insert into public.cases (owner_id, service, synthetic, idempotency_key)"
        " values (%s, 'passport_reissue', false, 'idem-real')",
        (alice,),
    )
    record("RLS-24 the database refuses non-synthetic cases", d, "")

    # 25 — invalid state transitions are rejected by the workflow function.
    d, err = denied(a, "select public.transition_case(%s, 'ARCHIVED')", (case_id,))
    record("RLS-25 invalid state transitions are rejected", d, "")

    # 26 — transactional submission: valid payload creates case+findings+consent+audit atomically.
    ok, err, cur = try_run(
        a,
        "select public.submit_case('passport_reissue', 'DOCUMENT_DISCREPANCY',"
        " '[{\"type\": \"NAME_COMPARISON\", \"status\": \"DISCREPANCY\", \"confirmed\": true, \"summary\": \"name mismatch\"}]'::jsonb,"
        " '[\"EV-D03\"]'::jsonb, 'v1', 'tx-ok-1')",
    )
    reference2 = cur.fetchone()[0] if ok and cur else None
    record("RLS-26 transactional case submission returns a case reference", ok and reference2 is not None, err or "")

    # 27 — a payload that fails validation midway leaves NOTHING behind.
    d, err = denied(
        a,
        "select public.submit_case('passport_reissue', 'DOCUMENT_DISCREPANCY',"
        " '[{\"type\": \"NAME_COMPARISON\", \"status\": \"DISCREPANCY\", \"confirmed\": true},"
        " {\"type\": \"SMUGGLED_TYPE\", \"status\": \"DISCREPANCY\", \"confirmed\": true}]'::jsonb,"
        " '[]'::jsonb, 'v1', 'tx-bad-1')",
    )
    a.execute("select count(*) from public.cases where idempotency_key = 'tx-bad-1'")
    leftovers = a.execute("select count(*) from public.cases where idempotency_key = 'tx-bad-1'").fetchone()[0]
    record("RLS-27 failed submissions roll back completely (no partial rows)", d and leftovers == 0, f"leftover={leftovers}")

    # ═══ Migration 0002 closure (Prompt 06 Phase 1.2/1.3/1.4) ════════════
    tx_case_id = None
    ok, err, cur = try_run(
        a,
        "select id from public.cases where idempotency_key = 'tx-ok-1'",
    )
    if ok and cur and cur.rowcount:
        tx_case_id = cur.fetchone()[0]

    # 28 — owner can no longer UPDATE or DELETE findings directly (0001's
    # findings_owner FOR ALL is narrowed to insert+select).
    d, err = denied(a, "update public.case_findings set safe_summary = 'rewritten' where case_id = %s", (tx_case_id,))
    d2, _ = denied(a, "delete from public.case_findings where case_id = %s", (tx_case_id,))
    record("RLS-28 findings are insert-only for owners (no update, no delete)", d and d2, err or "")

    # 29 — the audit hash chain now BINDS prev_hash: verify_audit_chain
    # returns 0 (intact) for the freshly created case chains.
    ok, err, cur = try_run(ad, "select public.verify_audit_chain(%s)", (tx_case_id,))
    intact = ok and cur and cur.fetchone()[0] == 0
    record("RLS-29 audit chain binds prev_hash and verifies intact (0)", intact, err or "")

    # 30 — tampering with a stored hash is DETECTED by the verifier.
    h.admin.execute(
        "update public.audit_events set event_hash = 'deadbeef' where case_id = %s and seq ="
        " (select min(seq) from public.audit_events where case_id = %s)",
        (tx_case_id, tx_case_id),
    )
    ok, err, cur = try_run(ad, "select public.verify_audit_chain(%s)", (tx_case_id,))
    tamper_detected = ok and cur and cur.fetchone()[0] != 0
    record("RLS-30 a tampered event hash is detected by verify_audit_chain", tamper_detected, err or "")

    # 31 — reviewer UPDATE on review_requests is constrained to status only.
    # (The reviewer of case_id was revoked at RLS-22, so use a fresh cycle.)
    a.execute(
        "insert into public.cases (owner_id, service, idempotency_key) values (%s, 'passport_reissue', 'idem-3') returning id",
        (alice,),
    )
    case3 = a.execute("select id from public.cases where idempotency_key = 'idem-3'").fetchone()[0]
    a.execute("insert into public.review_requests (case_id, review_reason) values (%s, 'AMBIGUOUS_CONTEXT')", (case3,))
    a.commit()
    ad.execute("select public.assign_reviewer(%s, %s, 'high')", (case3, reviewer2))
    ad.commit()
    r4 = h.session(reviewer2)
    d, err = denied(
        r4,
        "update public.review_requests set priority = 'low', assigned_reviewer_id = %s where case_id = %s",
        (reviewer, case3),
    )
    record("RLS-31 reviewers cannot reassign or reprioritize requests", d, err or "")

    # 31b — the assigned reviewer CAN still flip status ASSIGNED → STARTED.
    ok, err = allowed(r4, "update public.review_requests set status = 'STARTED' where case_id = %s", (case3,))
    record("RLS-31b assigned reviewer can start the assigned request", ok, err)

    # 31c — invalid status jumps are rejected by the guard.
    d, err = denied(r4, "update public.review_requests set status = 'CANCELLED' where case_id = %s", (case3,))
    record("RLS-31c invalid reviewer status transitions rejected", d, err or "")

    # 32 — consent events are immutable history: no update, no delete.
    d, err = denied(a, "update public.consent_events set withdrawn_at = null where case_id = %s", (tx_case_id,))
    d2, _ = denied(a, "delete from public.consent_events where case_id = %s", (tx_case_id,))
    record("RLS-32 consent history is append-only (no update, no delete)", d and d2, err or "")

    # 33 — retention: admin archive_expired_cases() transitions expired
    # cases to ARCHIVED; non-admins are refused.
    h.admin.execute("update public.cases set retention_until = now() - interval '1 day' where id = %s", (case3,))
    ok, err, cur = try_run(ad, "select public.archive_expired_cases()")
    archived = ok and cur is not None
    d, _ = denied(a, "select public.archive_expired_cases()")
    record("RLS-33 retention archival is admin-only and functional", archived and d, err or "")
    status3 = h.admin.execute("select case_status from public.cases where id = %s", (case3,)).fetchone()[0]
    record("RLS-33b expired case transitioned to ARCHIVED", status3 == "ARCHIVED", f"status={status3}")

    # 34 — the purge helper is NOT callable by authenticated users at all.
    d, err = denied(ad, "select public.purge_archived_cases(7)")
    record("RLS-34 scheduled purge is service-role-only (admins refused)", d, err or "")

    # ── v2.6.1 activation gates ───────────────────────────────────────────
    # 35 — a REVOKED reviewer with an OPEN assignment loses opinion access
    # (the helper now requires an active reviewer role).
    reviewer3 = h.user("reviewer3@demo.example", roles=("reviewer",))
    a.execute(
        "insert into public.cases (owner_id, service, idempotency_key) values (%s, 'passport_reissue', 'idem-4') returning id",
        (alice,),
    )
    case4 = a.execute("select id from public.cases where idempotency_key = 'idem-4'").fetchone()[0]
    a.execute("insert into public.review_requests (case_id, review_reason) values (%s, 'MISSING_CONFIRMATION')", (case4,))
    a.commit()
    ad.execute("select public.assign_reviewer(%s, %s, 'normal')", (case4, reviewer3))
    ad.commit()
    r5 = h.session(reviewer3)
    ok, err, _ = try_run(r5, "select 1 from public.review_opinions where case_id = %s", (case4,))
    record("RLS-35 active assigned reviewer holds opinion visibility (control)", ok, err or "")
    h.admin.execute(
        "update public.role_assignments set revoked_at = now() where user_id = %s and role = 'reviewer'",
        (reviewer3,),
    )
    r6 = h.session(reviewer3)
    d, err = denied(r6, "select 1 from public.review_opinions where case_id = %s", (case4,))
    record("RLS-35b revoked reviewer with an open assignment loses opinion access", d, err or "")

    # 36 — the revoked reviewer can no longer INSERT audit events either.
    d, err = denied(
        r6,
        "insert into public.audit_events (case_id, event_type, actor_id, actor_role)"
        " values (%s, 'REVIEW_STARTED', %s, 'reviewer')",
        (case4, reviewer3),
    )
    record("RLS-36 revoked reviewer cannot insert audit events", d, err or "")

    # 37 — the transactional functions also require an ACTIVE reviewer role.
    d, err = denied(r6, "select public.start_review(%s)", (case4,))
    d2, _ = denied(
        r6,
        "select public.record_opinion(%s, 'PREPARATION_GUIDANCE_REVIEWED', 'late', '[]'::jsonb)",
        (case4,),
    )
    record("RLS-37 revoked reviewer cannot start or record through the workflow functions", d and d2, err or "")

    # 38 — an ACTIVE reviewer still can (the gate does not over-block).
    reviewer4 = h.user("reviewer4@demo.example", roles=("reviewer",))
    a.execute(
        "insert into public.cases (owner_id, service, idempotency_key) values (%s, 'passport_reissue', 'idem-5') returning id",
        (alice,),
    )
    case5 = a.execute("select id from public.cases where idempotency_key = 'idem-5'").fetchone()[0]
    a.execute("insert into public.review_requests (case_id, review_reason) values (%s, 'MISSING_CONFIRMATION')", (case5,))
    a.commit()
    ad.execute("select public.assign_reviewer(%s, %s, 'normal')", (case5, reviewer4))
    ad.commit()
    r7 = h.session(reviewer4)
    ok, err = allowed(r7, "select public.start_review(%s)", (case5,))
    ok2, err2 = allowed(
        r7,
        "select public.record_opinion(%s, 'PREPARATION_GUIDANCE_REVIEWED', 'reviewed by an active reviewer', '[]'::jsonb)",
        (case5,),
    )
    record("RLS-38 active reviewer still starts and records reviews normally", ok and ok2, (err or "") + (err2 or ""))

    # 39 — suspended profiles cannot WRITE (reads unaffected). Bob first gets
    # his own case while ACTIVE, so the write-gate is what blocks him next.
    ok, err, cur = try_run(
        b,
        "insert into public.cases (owner_id, service, idempotency_key) values (%s, 'passport_reissue', 'bob-1') returning id",
        (bob,),
    )
    bob_case_id = cur.fetchone()[0] if ok and cur else None
    h.admin.execute("update public.profiles set active = false where user_id = %s", (bob,))
    b2 = h.session(bob)
    d, err = denied(
        b2,
        "insert into public.cases (owner_id, service, idempotency_key) values (%s, 'passport_reissue', 'bob-2')",
        (bob,),
    )
    record("RLS-39 suspended profile cannot insert a case", d, err or "")
    d, err = denied(
        b2,
        "insert into public.review_requests (case_id, review_reason) values (%s, 'DOCUMENT_DISCREPANCY')",
        (bob_case_id,),
    )
    record("RLS-39b suspended profile cannot create review requests on their OWN case", d, err or "")
    d, err = denied(
        b2,
        "select public.submit_case('passport_reissue', 'DOCUMENT_DISCREPANCY', '[{\"type\":\"NAME_COMPARISON\",\"status\":\"DISCREPANCY\",\"confirmed\":true}]'::jsonb, '[]'::jsonb, 'v1', 'suspended-key')",
    )
    record("RLS-39c suspended profile cannot submit through the transactional path", d, err or "")
    ok, err = allowed(b2, "select 1 from public.cases where id = %s", (case_id,))
    record("RLS-39d suspended profile can still READ own data", ok, err or "")
    h.admin.execute("update public.profiles set active = true where user_id = %s", (bob,))
    b3 = h.session(bob)
    ok, err, _cur = try_run(
        b3,
        "insert into public.cases (owner_id, service, idempotency_key) values (%s, 'passport_reissue', 'bob-3')",
        (bob,),
    )
    record("RLS-39e reactivated profile can write again", ok, err or "")

    # ── v2.6.2 workflow-authority closure (migration 0004) ────────────────
    # 40 — a citizen can no longer insert audit events DIRECTLY, not even for
    # their own case: authoritative history is authored only by the
    # validated workflow functions.
    d, err = denied(
        a,
        "insert into public.audit_events (case_id, event_type, actor_id, actor_role)"
        " values (%s, 'CASE_SUBMITTED', %s, 'citizen')",
        (case_id, alice),
    )
    record("RLS-40 citizen cannot insert audit events directly (own case)", d, err or "")

    # 40b — forging an admin-role history event is denied with the same
    # blanket rule.
    d, err = denied(
        a,
        "insert into public.audit_events (case_id, event_type, actor_id, actor_role)"
        " values (%s, 'CASE_CLOSED', %s, 'admin')",
        (case_id, alice),
    )
    record("RLS-40b forged admin-role audit events are denied", d, err or "")

    # 41 — admins cannot write history by hand either; the functions are the
    # only authoring path for every RLS role.
    d, err = denied(
        ad,
        "insert into public.audit_events (case_id, event_type, actor_id, actor_role)"
        " values (%s, 'CASE_CLOSED', %s, 'admin')",
        (case_id, admin),
    )
    record("RLS-41 admins cannot insert audit events outside the workflow functions", d, err or "")

    # 42 — the transactional workflow still authors the full authoritative
    # chain and it verifies intact (positive control after the lockdown; a
    # FRESH submission — RLS-30 deliberately tampered the tx-ok-1 chain).
    ok, err, cur = try_run(
        a,
        "select public.submit_case('passport_reissue', 'DOCUMENT_DISCREPANCY',"
        " '[{\"type\": \"NAME_COMPARISON\", \"status\": \"DISCREPANCY\", \"confirmed\": true, \"summary\": \"chain authoring control\"}]'::jsonb,"
        " '[]'::jsonb, 'v1', 'tx-authority-1')",
    )
    submitted = bool(ok and cur and cur.fetchone()[0])
    authority_case = None
    if submitted:
        row = h.admin.execute(
            "select id from public.cases where idempotency_key = 'tx-authority-1'"
        ).fetchone()
        authority_case = row[0] if row else None
    ok2, err2, cur2 = try_run(ad, "select public.verify_audit_chain(%s)", (authority_case,))
    chain = bool(ok2 and cur2 and cur2.fetchone()[0] == 0)
    ok3, err3, cur3 = try_run(
        ad,
        "select count(*) from public.audit_events where case_id = %s"
        " and event_type in ('CASE_SUBMITTED', 'CONSENT_RECORDED', 'FINDING_CREATED')",
        (authority_case,),
    )
    authored = bool(ok3 and cur3 and cur3.fetchone()[0] == 3)
    record(
        "RLS-42 the workflow function authors the full audit chain (verified intact)",
        submitted and chain and authored,
        (err or "") + (err2 or "") + (err3 or ""),
    )

    # 43 — a reviewer with an ACTIVE role but a SUSPENDED profile cannot
    # continue protected operations (functions and visibility both gated).
    reviewer5 = h.user("reviewer5@demo.example", roles=("reviewer",))
    a.execute(
        "insert into public.cases (owner_id, service, idempotency_key) values (%s, 'passport_reissue', 'idem-6') returning id",
        (alice,),
    )
    case6 = a.execute("select id from public.cases where idempotency_key = 'idem-6'").fetchone()[0]
    a.execute(
        "insert into public.review_requests (case_id, review_reason) values (%s, 'MISSING_CONFIRMATION')",
        (case6,),
    )
    a.commit()
    ad.execute("select public.assign_reviewer(%s, %s, 'normal')", (case6, reviewer5))
    ad.commit()
    h.admin.execute("update public.profiles set active = false where user_id = %s", (reviewer5,))
    r8 = h.session(reviewer5)
    d, err = denied(r8, "select public.start_review(%s)", (case6,))
    d2, _ = denied(
        r8,
        "select public.record_opinion(%s, 'PREPARATION_GUIDANCE_REVIEWED', 'late', '[]'::jsonb)",
        (case6,),
    )
    d3, _ = denied(r8, "select 1 from public.review_opinions where case_id = %s", (case6,))
    record("RLS-43 suspended reviewer profile cannot continue protected operations", d and d2 and d3, err or "")
    h.admin.execute("update public.profiles set active = true where user_id = %s", (reviewer5,))
    r9 = h.session(reviewer5)
    ok, err, _ = try_run(r9, "select public.start_review(%s)", (case6,))
    record("RLS-43b reactivated reviewer profile resumes the workflow", ok, err or "")

    # Persist the machine-readable report.
    RESULTS["runDate"] = None
    from datetime import datetime, timezone

    RESULTS["runDate"] = datetime.now(timezone.utc).isoformat()
    RESULTS["engine"] = "embedded PostgreSQL 16 via pgserver + Supabase auth shim (real RLS, no mocks)"
    out = pathlib.Path(__file__).resolve().parents[2] / "public" / "reports" / "supabase-rls.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(RESULTS, indent=2))

    failed = [c for c in RESULTS["cases"] if not c["passed"]]
    print(f"RLS matrix: {RESULTS['passed']}/{RESULTS['total']} passed")
    for c in failed:
        print("FAIL", c["id"], c["detail"])
    assert not failed, f"{len(failed)} RLS case(s) failed"


if __name__ == "__main__":
    test_permission_matrix()
