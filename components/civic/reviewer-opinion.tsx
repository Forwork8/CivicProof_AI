'use client';

import React, { useState } from 'react';

const OUTCOMES = [
  ['MORE_INFORMATION_REQUIRED', 'More information required'],
  ['SOURCE_CLARIFICATION_RECOMMENDED', 'Source clarification recommended'],
  ['DOCUMENT_CORRECTION_REVIEW_RECOMMENDED', 'Document correction review recommended'],
  ['INSUFFICIENT_EVIDENCE', 'Insufficient evidence'],
  ['PREPARATION_GUIDANCE_REVIEWED', 'Preparation guidance reviewed'],
] as const;

/** Reviewer workspace actions: start the review, record an opinion, correct one. */
export default function ReviewerOpinion({ caseId, started, existingOpinions }: { caseId: string; started: boolean; existingOpinions: { id: string; outcome: string }[] }) {
  const [outcome, setOutcome] = useState<string>(OUTCOMES[0][0]);
  const [opinion, setOpinion] = useState('');
  const [evidence, setEvidence] = useState('');
  const [limitations, setLimitations] = useState('');
  const [supersedes, setSupersedes] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function call(action: string, extra: Record<string, unknown> = {}) {
    setBusy(true);
    setMessage('');
    try {
      const res = await fetch('/api/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, case_id: caseId, ...extra }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'The action failed.');
      setMessage('Recorded. Every opinion and correction is append-only.');
      setTimeout(() => window.location.reload(), 600);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'The action failed.');
    } finally {
      setBusy(false);
    }
  }

  if (!started) {
    return (
      <div className="form-content">
        <button className="button primary" disabled={busy} onClick={() => call('start')}>
          Start review (case → IN_REVIEW)
        </button>
        {message && <p className="microcopy">{message}</p>}
      </div>
    );
  }

  return (
    <div className="form-content">
      <h4>Record an opinion (append-only)</h4>
      <label>
        Outcome
        <select value={outcome} onChange={(e) => setOutcome(e.target.value)}>
          {OUTCOMES.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Opinion (internal preparation recommendation — never a government decision; no URLs, no identifiers)
        <textarea
          value={opinion}
          maxLength={2000}
          rows={4}
          onChange={(e) => setOpinion(e.target.value)}
          placeholder="What the reviewed evidence supports, and what remains unclear…"
        />
      </label>
      <label>
        Evidence references (comma-separated, e.g. EV-D03)
        <input value={evidence} onChange={(e) => setEvidence(e.target.value)} placeholder="EV-D03, EV-D08" />
      </label>
      <label>
        Limitations (optional, ≤500 chars)
        <input value={limitations} maxLength={500} onChange={(e) => setLimitations(e.target.value)} />
      </label>
      {existingOpinions.length > 0 && (
        <label>
          Correction — supersedes an earlier opinion (append-only: the original stays)
          <select value={supersedes} onChange={(e) => setSupersedes(e.target.value)}>
            <option value="">— new opinion, not a correction —</option>
            {existingOpinions.map((o) => (
              <option key={o.id} value={o.id}>
                {o.outcome.slice(0, 30)}… ({o.id.slice(0, 8)})
              </option>
            ))}
          </select>
        </label>
      )}
      <button
        className="button primary"
        disabled={busy || opinion.trim().length < 1}
        onClick={() =>
          call('opinion', {
            outcome,
            opinion,
            evidence_refs: evidence.split(',').map((s) => s.trim()).filter(Boolean),
            limitations,
            ...(supersedes ? { supersedes_opinion_id: supersedes } : {}),
          })
        }
      >
        {supersedes ? 'Append correction' : 'Append opinion'}
      </button>
      {message && <p className="microcopy">{message}</p>}
    </div>
  );
}
