/**
 * Authorization logic (pure, database-free) mirroring the SQL policies in
 * supabase/migrations/0001_human_review.sql. The database RLS is the real
 * boundary; these pure functions give the application layer the same rules
 * for UI gating, route guards and request validation — defense in depth,
 * never a replacement for RLS.
 */

const CASE_STATUSES = ['SUBMITTED', 'IN_REVIEW', 'REVIEWED', 'CLOSED', 'NEEDS_MORE_INFORMATION', 'WITHDRAWN', 'ARCHIVED'];

const ROLE_HIERARCHY = { citizen: 1, reviewer: 2, admin: 3 };

export function highestRole(roles) {
  let best = 'citizen';
  for (const r of roles) {
    if (r === 'admin') return 'admin';
    if (r === 'reviewer') best = 'reviewer';
  }
  return best;
}

/** State machine (mirrors the SQL transition_case function exactly). */
export const ALLOWED_TRANSITIONS = {
  SUBMITTED: [
    { to: ['IN_REVIEW'], by: ['reviewer'] },
    { to: ['NEEDS_MORE_INFORMATION', 'WITHDRAWN'], by: ['owner', 'admin'] },
    { to: ['CLOSED'], by: ['admin'] },
  ],
  IN_REVIEW: [
    { to: ['REVIEWED'], by: ['reviewer'] },
    { to: ['NEEDS_MORE_INFORMATION'], by: ['reviewer', 'admin'] },
    { to: ['CLOSED'], by: ['admin'] },
  ],
  NEEDS_MORE_INFORMATION: [
    { to: ['IN_REVIEW'], by: ['reviewer'] },
    { to: ['CLOSED'], by: ['admin'] },
  ],
  REVIEWED: [
    { to: ['CLOSED'], by: ['admin'] },
    { to: ['IN_REVIEW'], by: ['reviewer'] },
  ],
  WITHDRAWN: [{ to: ['ARCHIVED'], by: ['admin'] }],
  CLOSED: [{ to: ['ARCHIVED'], by: ['admin'] }],
  ARCHIVED: [],
};

export function canTransition(from, to, actorKind) {
  const rules = ALLOWED_TRANSITIONS[from] || [];
  return rules.some((rule) => rule.to.includes(to) && rule.by.includes(actorKind));
}

/** Reviewer outcomes (constrained; never a government decision). */
export const REVIEW_OUTCOMES = [
  'MORE_INFORMATION_REQUIRED',
  'SOURCE_CLARIFICATION_RECOMMENDED',
  'DOCUMENT_CORRECTION_REVIEW_RECOMMENDED',
  'INSUFFICIENT_EVIDENCE',
  'PREPARATION_GUIDANCE_REVIEWED',
];

export const REVIEW_REASONS = [
  'DOCUMENT_DISCREPANCY',
  'MISSING_CONFIRMMENT',
  'AMBIGUOUS_CONTEXT',
  'INSUFFICIENT_EVIDENCE',
  'CONFLICTING_SOURCE',
  'PENDING_SPECIALIST_REVIEW',
  'UNSUPPORTED_REQUIREMENT',
  'LOW_QUALITY_EXTRACTION',
];

export const AUDIT_EVENT_TYPES = [
  'CASE_SUBMITTED',
  'CONSENT_RECORDED',
  'FINDING_CREATED',
  'REVIEW_REQUESTED',
  'REVIEWER_ASSIGNED',
  'REVIEW_STARTED',
  'OPINION_ADDED',
  'MORE_INFORMATION_REQUESTED',
  'OPINION_CORRECTED',
  'CASE_CLOSED',
  'CASE_ARCHIVED',
];

/** Can this actor read this case? (application mirror of the RLS policies) */
export function canReadCase(actor, testCase, assignment) {
  if (!actor) return false;
  if (actor.role === 'admin') return true;
  if (actor.id === testCase.owner_id) return true;
  if (actor.role === 'reviewer' && assignment && assignment.case_id === testCase.id && assignment.reviewer_id === actor.id && ['ASSIGNED', 'STARTED'].includes(assignment.status)) return true;
  return false;
}

/** Can this actor append an opinion to this case? */
export function canAppendOpinion(actor, testCase, assignment) {
  return Boolean(
    actor &&
    actor.role === 'reviewer' &&
    assignment &&
    assignment.case_id === testCase.id &&
    assignment.reviewer_id === actor.id &&
    assignment.status === 'STARTED' &&
    ['IN_REVIEW', 'REVIEWED'].includes(testCase.status)
  );
}

/** Is the finding payload within the strict submission allowlist? */
export const FINDING_TYPES = ['NAME_COMPARISON', 'DOB_COMPARISON', 'ASSISTANT_FINDING'];
export const COMPARISON_STATES = ['CONSISTENT', 'DISCREPANCY', 'MISSING', 'UNCONFIRMED', 'AMBIGUOUS', 'INVALID_FORMAT'];
export const CASE_SERVICES = ['passport_reissue', 'passport_reissue_mrp'];
export const CONSENT_VERSION = 'v1';

const ALLOWED_PAYLOAD_KEYS = new Set(['service', 'synthetic', 'findings', 'review_reason', 'evidence_ids', 'consent_version', 'idempotency_key']);

export function validateCasePayload(payload, options = {}) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return { ok: false, error: 'A case payload object is required.' };
  const p = payload;
  // Strict allowlist: unknown fields are rejected flat, whatever they contain.
  const extraKeys = Object.keys(p).filter((k) => !ALLOWED_PAYLOAD_KEYS.has(k));
  if (extraKeys.length) return { ok: false, error: 'Unknown field in case payload: ' + extraKeys[0] };
  if (p.service !== 'passport_reissue') return { ok: false, error: 'Unsupported service scope.' };
  if (p.synthetic !== true) return { ok: false, error: 'Only synthetic demonstration cases are accepted.' };
  if (!Array.isArray(p.findings) || p.findings.length === 0 || p.findings.length > 10) {
    return { ok: false, error: 'Findings must be a non-empty array (max 10).' };
  }
  for (const f of p.findings) {
    if (!f || typeof f !== 'object' || Array.isArray(f) || Object.keys(f).some(k=>!['type','status','confirmed'].includes(k))) return { ok: false, error: 'Invalid finding entry.' };
    if (!FINDING_TYPES.includes(f.type)) return { ok: false, error: 'Invalid finding type.' };
    if (!COMPARISON_STATES.includes(f.status)) return { ok: false, error: 'Invalid comparison status.' };
    if (typeof f.confirmed !== 'boolean') return { ok: false, error: 'Finding confirmation flag required.' };
  }
  if (!REVIEW_REASONS.includes(p.review_reason)) return { ok: false, error: 'Invalid review reason.' };
  if (!Array.isArray(p.evidence_ids) || p.evidence_ids.length>10) return { ok: false, error: 'Evidence references required (may be empty).' };
  const registry = options.registryIds || null;
  for (const id of p.evidence_ids) {
    if (typeof id !== 'string' || !/^EV-[A-Z]\d{2}$/.test(id)) return { ok: false, error: 'Invalid evidence reference.' };
    if (registry && !registry.has(id)) return { ok: false, error: 'Unknown evidence reference: ' + id };
  }
  if (p.consent_version !== CONSENT_VERSION) return { ok: false, error: 'Consent version mismatch.' };
  // No unrestricted text fields; idempotency is a machine-generated opaque token.
  if (p.idempotency_key !== undefined && (typeof p.idempotency_key !== 'string' || !/^case-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(p.idempotency_key))) return {ok:false,error:'Invalid idempotency key.'};
  return { ok: true, value: p };
}
