'use client';

/**
 * Request Human Review (Phase 7 / Phase 15 steps 8–11).
 *
 * Shown when a structured comparison exists. Before submitting, the citizen
 * sees exactly what will be shared (redacted, allowlisted), the purpose, the
 * retention policy, and a synthetic demonstration notice — then gives
 * explicit consent. Nothing is ever uploaded automatically because the AI is
 * uncertain. When Supabase is unconfigured or the user is not signed in, the
 * honest disabled state explains why.
 */
import React, { useRef, useState } from 'react';
import Link from 'next/link';

type FindingLite = { type: string; status: string; confirmed: boolean };

export default function ReviewRequest({
  findings,
  evidenceIds,
  lang,
}: {
  findings: FindingLite[];
  evidenceIds: string[];
  lang: 'en' | 'bn';
}) {
  const t = (en: string, bn: string) => (lang === 'bn' ? bn : en);
  const [reason, setReason] = useState('DOCUMENT_DISCREPANCY');
  const [consented, setConsented] = useState(false);
  const [result, setResult] = useState<{ reference: string } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const idempotencyKeyRef = useRef<string | null>(null);

  const payload = {
    service: 'passport_reissue',
    synthetic: true,
    findings,
    review_reason: reason,
    evidence_ids: evidenceIds,
    consent_version: 'v1',
  };

  async function submit() {
    setBusy(true);
    setError('');
    try {
      if(typeof crypto==='undefined'||!crypto.randomUUID) throw new Error(t('Secure browser required to submit a case.','কেস জমা দিতে নিরাপদ ব্রাউজার প্রয়োজন।'));
      const res = await fetch('/api/cases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
        ...payload,
        idempotency_key:
          idempotencyKeyRef.current ??
          (idempotencyKeyRef.current =
            'case-' +
            crypto.randomUUID()),
      }),
      });
      const data = (await res.json()) as { reference?: string; error?: string };
      if (res.status === 401) throw new Error(t('Sign in first (authorized demo accounts).', 'আগে সাইন ইন করুন।'));
      if (res.status === 503) throw new Error(t('Review workflows are not configured on this deployment — nothing was stored.', 'এই সাইটে রিভিউ ওয়ার্কফ্লো চালু নেই — কিছু সংরক্ষণ হয়নি।'));
      if (!res.ok || !data.reference) throw new Error(data.error || 'The submission failed.');
      setResult({ reference: data.reference });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The submission failed.');
    } finally {
      setBusy(false);
    }
  }

  if (result) {
    return (
      <section className="panel">
        <h3>{t('Review requested', 'রিভিউ চাওয়া হয়েছে')}</h3>
        <p>
          {t('Your case reference', 'আপনার কেস রেফারেন্স')}: <strong>{result.reference}</strong>
        </p>
        <p className="microcopy">
          {t(
            'An authorized reviewer will examine the redacted findings. You will see the permitted outcome here and in your account once the review is complete. This is preparation support — never a government decision.',
            'একজন অনুমোদিত রিভিউয়ার সংক্ষিপ্ত ফাইন্ডিং দেখবেন। রিভিউ শেষ হলে এখানে ও আপনার অ্যাকাউন্টে অনুমোদিত ফলাফল দেখা যাবে। এটি প্রস্তুতি-সহায়তা — সরকারি সিদ্ধান্ত নয়।'
          )}
        </p>
      </section>
    );
  }

  return (
    <section className="panel">
      <div className="panel-title">
        <h3>{t('Request human review', 'মানব রিভিউ চান')}</h3>
      </div>
      <p className="microcopy">
        {t(
          'The comparison shows a discrepancy or uncertainty a human should look at. Nothing is uploaded automatically.',
          'তুলনায় এমন অসঙ্গতি বা অনিশ্চয়তা আছে যা একজন মানুষ দেখা উচিত। কিছু স্বয়ংক্রিয়ভাবে আপলোড হয় না।'
        )}
      </p>
      <label>
        {t('Why review is recommended', 'রিভিউ কেন দরকার')}
        <select value={reason} onChange={(e) => setReason(e.target.value)}>
          <option value="DOCUMENT_DISCREPANCY">{t('Document discrepancy', 'নথিতে অসঙ্গতি')}</option>
          <option value="MISSING_CONFIRMATION">{t('Missing confirmation', 'নিশ্চিতকরণ নেই')}</option>
          <option value="AMBIGUOUS_CONTEXT">{t('Ambiguous citizen context', 'অস্পষ্ট পরিস্থিতি')}</option>
          <option value="INSUFFICIENT_EVIDENCE">{t('Insufficient evidence', 'প্রমাণ অপর্যাপ্ত')}</option>
          <option value="PENDING_SPECIALIST_REVIEW">{t('Pending specialist review', 'বিশেষজ্ঞ পর্যালোচনা বাকি')}</option>
          <option value="UNSUPPORTED_REQUIREMENT">{t('Unsupported requirement', 'অসমর্থিত দাবি')}</option>
          <option value="LOW_QUALITY_EXTRACTION">{t('Low-quality document extraction', 'নিম্নমানের এক্সট্র্যাকশন')}</option>
        </select>
      </label>
      <details>
        <summary>
          {t('Exactly what will be shared (redacted preview)', 'ঠিক কী শেয়ার হবে (রিড্যাক্টেড প্রিভিউ)')}
        </summary>
        <pre className="ocr-text">{JSON.stringify(payload, null, 2)}</pre>
        <p className="microcopy">
          {t(
            'Purpose: a reviewer examines your redacted structured findings to give preparation guidance. Retention: synthetic case records are kept at most 30 days, then removed. Not shared: your name, birth date, document numbers, documents, OCR text, or questions.',
            'উদ্দেশ্য: একজন রিভিউয়ার আপনার রিড্যাক্টেড ফাইন্ডিং দেখে প্রস্তুতি-নির্দেশনা দেবেন। সংরক্ষণ: সিন্থেটিক কেস সর্বোচ্চ ৩০ দিন। শেয়ার হয় না: নাম, জন্মতারিখ, নথি নম্বর, ডকুমেন্ট, OCR লেখা, প্রশ্ন।'
          )}
        </p>
      </details>
      <label className="consent-row">
        <input type="checkbox" checked={consented} onChange={(e) => setConsented(e.target.checked)} />
        {t(
          'I consent to sharing these redacted findings for review. This is a synthetic demonstration — no real identity documents are involved.',
          'আমি রিড্যাক্টেড ফাইন্ডিং শেয়ারে সম্মত। এটি সিন্থেটিক প্রদর্শনী — কোনো প্রকৃত পরিচয়পত্র নেই।'
        )}
      </label>
      <button className="button primary" disabled={!consented || busy} onClick={submit}>
        {busy ? t('Submitting…', 'পাঠানো হচ্ছে…') : t('Submit review request', 'রিভিউ অনুরোধ পাঠান')}
      </button>
      {error && <p className="microcopy">{error}</p>}
      <p className="microcopy">
        <Link href="/account">{t('My account / case status', 'আমার অ্যাকাউন্ট / কেস স্ট্যাটাস')}</Link>
      </p>
    </section>
  );
}
