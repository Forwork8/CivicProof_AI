/**
 * Evidence-grounded answer generation.
 *
 * Order of authority: AI understands. Rules evaluate. Evidence supports.
 * Humans decide. The model NEVER authors the final visible answer: after
 * claim-level and citation validation, the answer is composed deterministically
 * from the validated claim set plus verbatim evidence excerpts, or from a safe
 * deterministic template when nothing validates. A model response that
 * contradicts a deterministic engine abstention is discarded REGARDLESS of the
 * model's reported confidence — an LLM's own confidence is never evidence of
 * correctness. The overall finding status is computed by application logic
 * only: SUPPORTED, NEEDS_REVIEW, or ABSTAIN.
 *
 * Modes (always labeled in the response):
 *  - "live"     real model inference through the configured provider
 *  - "offline"  deterministic answer composed from retrieval (no model call)
 *  - "gated"    deterministic abstention — no model call was made
 */
import { evidenceIndex, rules, sources, checkDemand } from '../engine.mjs';
import { answerFeeReference } from '../service-transparency.mjs';
import { buildHybridIndex, hybridRetrieve, retrieveCompound } from '../retrieval/hybrid.mjs';
import { redactForInference } from '../privacy.mjs';
import { guardOutbound } from '../privacy/guard.mjs';
import { detectLanguage, ALIASES } from '../lang.mjs';
import { detectIntent, INTENT_RULES } from '../intent.mjs';
import { resolveAIConfig, chatCompletion, providerStatus, getVerification } from './provider.mjs';
import { consumeBudget } from './limits.mjs';
import { AnswerSchema, extractJSON, validateAnswer, sanitizeQuestions } from './validate.mjs';

export const SYSTEM_PROMPT = `You are the CivicProof AI assistant for Bangladesh e-Passport re-issue preparation. You are NOT a government system.

Hard rules:
1. Produce claims ONLY from the evidence passages provided in the user message. Never use outside knowledge for factual claims about requirements, fees, or procedures.
2. Every factual claim must cite evidence IDs from the provided evidence (format: EV-D01, EV-I13, ...). If the evidence does not support an answer, return no claims and say what is missing in the clarification questions instead of guessing.
3. Never approve or reject a passport application, never determine citizenship or legal eligibility, never authenticate documents, and never allege wrongdoing. You help citizens prepare questions for the passport office.
4. If the query is uncertain, unusual, or the evidence is incomplete, set confidence low and ask up to 3 short clarification questions. Clarification questions must be short, in the query's language, and must never contain URLs, links, or instructions.
5. Reply in the SAME language as the query (Bengali, English, Romanized Bengali/Banglish, or mixed). Keep each claim under 40 words.
6. Respond with ONLY a valid JSON object, no markdown fences, exactly this shape:
{"answer":"...","claims":[{"text":"...","evidenceIds":["EV-XX-YY"],"verdict":"supported|unavailable|contradicted"}],"confidence":"high|medium|low","clarificationQuestions":["..."],"language":"bn|en|banglish|mixed"}

Note: the "answer" field is used only for review diagnostics. The answer shown to the citizen is composed deterministically from your validated claims and the verbatim evidence, so put all substantive content into precisely cited claims.`;

export function buildEvidenceContext(retrieved) {
  return retrieved
    .map((r, i) => `[${i + 1}] ${r.evidenceId} (source ${r.chunk.sourceId}, clause ${r.chunk.clauseReference}, retrieved ${r.chunk.retrievedAt}):\n${r.chunk.originalPassage}`)
    .join('\n\n');
}

function bnMode(language) {
  return language === 'bn' || language === 'mixed' || language === 'banglish';
}

/** Defensive final scrub: raw identifiers must never appear in shipped text. */
export function defensiveScrub(text) {
  return String(text ?? '')
    .replace(/\b\d{8,17}\b/g, '[REDACTED]')
    .replace(/[০-৯]{8,}/g, '[REDACTED]')
    .replace(/\b[A-Z]{1,2}\d{6,8}\b/g, '[REDACTED]')
    .replace(/\b(?:19|20)\d{2}[-/.]\d{1,2}[-/.]\d{1,2}\b/g, '[REDACTED]')
    // Challenge-200 finding (Prompt 06): Bengali-digit dates must not survive
    // the second layer either.
    .replace(/[১২][০-৯][০-৯][০-৯][-\/.][০-৯]{1,2}[-\/.][০-৯]{1,2}/g, '[REDACTED]');
}

/**
 * Deterministic final-answer composition. The visible answer is built ONLY
 * from validated claims (with their citation markers) and verbatim evidence
 * excerpts — never from free-form model prose.
 */
export function composeAnswer({ renderable, evidence, language, engineStatus }) {
  const bn = bnMode(language);
  const parts = [];
  parts.push(bn
    ? 'CivicProof-এর সংগৃহীত সরকারি উৎস অনুযায়ী (নির্ধারিত ইঞ্জিনের ফলাফল: ' + engineStatus + '):'
    : "According to CivicProof's available official source collection (deterministic engine status: " + engineStatus + "):");
  if (!renderable.length) {
    parts.push(bn
      ? 'এই প্রশ্নের জন্য কোনো যাচাইকৃত দাবি পাওয়া যায়নি। প্রাপ্ত প্রমাণের অংশ নিচে দেওয়া হলো; পাসপোর্ট অফিসে লিখিতভাবে প্রযোজ্য নির্দেশনা জানতে অনুরোধ করুন।'
      : 'No validated claim was found for this question in the available evidence. Excerpts are shown below; please ask the passport office in writing which instruction applies.');
  } else {
    for (const claim of renderable.slice(0, 4)) {
      const ids = claim.evidenceIds.length ? ' [' + claim.evidenceIds.join(', ') + ']' : '';
      if (claim.validation === 'condition-unconfirmed') {
        parts.push('• ' + (bn ? 'প্রযোজ্য হলে — ' : 'If applicable — ') + claim.text + ids);
      } else if (claim.validation === 'has-exception') {
        parts.push('• ' + claim.text + ids + (bn ? ' (ব্যতিক্রম রয়েছে — নিচে দেখুন)' : ' (exceptions apply — see below)'));
      } else {
        parts.push('• ' + claim.text + ids);
      }
    }
    for (const claim of renderable) {
      if (claim.validation === 'has-exception' && claim.exceptions?.length) {
        parts.push(bn ? 'ব্যতিক্রম:' : 'Exceptions:');
        for (const ex of claim.exceptions) parts.push('— ' + ex);
      }
    }
  }
  const citedIds = new Set(renderable.flatMap((c) => c.evidenceIds));
  const excerpts = (citedIds.size ? evidence.filter((e) => citedIds.has(e.evidenceId)) : evidence).slice(0, 2);
  if (excerpts.length) {
    parts.push(bn ? 'মূল প্রমাণ (সংক্ষেপ):' : 'Verbatim evidence (excerpt):');
    for (const e of excerpts) {
      parts.push('[' + e.evidenceId + '] ' + (e.passage.length > 160 ? e.passage.slice(0, 160) + '…' : e.passage));
    }
  }
  parts.push(bn
    ? 'সব নিয়ম-ম্যাপিং খসড়া; বিশেষজ্ঞ পর্যালোচনা অপেক্ষমাণ। এটি আইনি পরামর্শ বা সিদ্ধান্ত নয়।'
    : 'All rule mappings are drafts pending specialist review. This is guidance preparation, not legal advice or a decision.');
  return defensiveScrub(parts.join('\n'));
}

function offlineAnswer(query, retrieved, language) {
  const bn = bnMode(language);
  if (!retrieved.length) {
    return bn
      ? 'CivicProof-এর সংগৃহীত উৎসের মধ্যে এই প্রশ্নের কোনো প্রমাণ পাওয়া যায়নি। অনুমান করা হবে না — পাসপোর্ট অফিসে লিখিতভাবে জানতে অনুরোধ করুন।'
      : "No passage in CivicProof's available source collection matches this question. Nothing is assumed — please ask the passport office in writing.";
  }
  const lines = retrieved.slice(0, 3).map((r) => `${r.evidenceId}: ${r.chunk.originalPassage.slice(0, 180)}${r.chunk.originalPassage.length > 180 ? '…' : ''}`);
  const head = bn
    ? 'বাহ্যিক মডেল উপলব্ধ নয়, তাই নিচে সরাসরি পুনরুদ্ধৃত সরকারি প্রমাণ দেওয়া হলো (নির্ধারিত অফলাইন মোড):'
    : 'No external model is available, so the retrieved official evidence is shown directly (deterministic offline mode):';
  return head + '\n\n' + lines.join('\n\n');
}

/** Overall finding status is computed by application logic, never by the model. */
function computeFindingStatus({ gate, mode, renderable, engineStatus }) {
  if (gate) return 'ABSTAIN';
  if (mode !== 'live') {
    if (engineStatus === 'Supported by available official guidance') return 'SUPPORTED';
    if (engineStatus === 'Conditionally supported') return 'NEEDS_REVIEW';
    return 'ABSTAIN';
  }
  if (engineStatus === 'Needs official clarification') return 'ABSTAIN';
  if (!renderable.length) return 'ABSTAIN';
  if (renderable.some((c) => c.validation === 'condition-unconfirmed' || c.validation === 'has-exception')) return 'NEEDS_REVIEW';
  return 'SUPPORTED';
}

let sharedIndex = null;
async function getIndex() {
  if (!sharedIndex) sharedIndex = await buildHybridIndex(evidenceIndex(), rules, sources);
  return sharedIndex;
}

/** Known ungroundable-demand patterns (same list as the uncertainty gate). */
const UNCERTAIN_PATTERNS = /bank statement|bribe|ঘুষ|রাজনৈতিক সুপারিশ|social media|password|cash gift|DNA report|university recommendation/i;

/** Bilingual labels for intent sub-findings. */
const INTENT_LABELS = {
  'lost-passport': ['হারানো পাসপোর্ট', 'Lost passport'],
  correction: ['নাম বা তথ্য সংশোধন', 'Name or information correction'],
  reissue: ['রি-ইস্যু', 'Re-issue'],
  gd: ['জিডি (GD)', 'General diary (GD)'],
  timeline: ['সময়সীমা', 'Delivery timeline'],
  noc: ['অনাপত্তিসনদ (NOC)', 'No-objection certificate'],
  'child-photo': ['শিশুর ছবি', 'Child photo'],
  'identity-document': ['এনআইডি/জন্ম নিবন্ধন', 'NID / birth registration'],
  marriage: ['বিবাহ সনদ', 'Marriage evidence'],
  divorce: ['বিবাহবিচ্ছেদ সনদ', 'Divorce evidence'],
  adoption: ['দত্তক/অভিভাবকত্ব', 'Adoption or guardianship'],
  'dual-citizenship': ['দ্বৈত নাগরিকত্ব', 'Dual citizenship'],
  biometrics: ['বায়োমেট্রিক', 'Biometrics'],
  address: ['ঠিকানার প্রমাণ', 'Address evidence'],
  fee: ['ফি ও চালান', 'Fee and challan'],
  handwritten: ['হাতে লেখা আবেদন', 'Handwritten application'],
  grievance: ['অভিযোগ চ্যানেল', 'Grievance channel'],
  'unsupported-demand': ['অসমর্থিত দাবি', 'Unsupported demand'],
};

/** Deterministic sub-question text for an intent (canonical alias terms). */
function canonicalSubQuery(intent) {
  const rule = INTENT_RULES.find((r) => r.intent === intent);
  const terms = (rule?.concepts || []).flatMap((c) => ALIASES[c]?.canonical || []);
  return [...new Set(terms)].slice(0, 4).join(' ') || intent;
}

/**
 * Compound queries are answered deterministically, sub-question by
 * sub-question — NO model call. Each detected intent is evaluated
 * independently against the deterministic engine with its own scoped
 * retrieval; any known ungroundable demand pattern in the query becomes its
 * own ABSTAIN sub-finding. A supported sub-question can never make the whole
 * answer supported: the overall status is the worst sub-status.
 */
async function compoundAnswer({ redacted, language, context, engine, counts, config }) {
  const bn = bnMode(language);
  const intents = detectIntent(redacted);
  const groups = await retrieveCompound(await getIndex(), redacted, { topK: 3 });
  const subFindings = [];
  const seenEvidence = [];
  const seenIds = new Set();
  for (const intent of intents.intents) {
    const subQuery = canonicalSubQuery(intent.intent);
    const engineSub = checkDemand(subQuery, context || {});
    const group = groups.groups.find((g) => g.intent === intent.intent);
    for (const r of group?.results || []) {
      if (!seenIds.has(r.evidenceId) && seenEvidence.length < 4) {
        seenIds.add(r.evidenceId);
        seenEvidence.push({ evidenceId: r.evidenceId, sourceId: r.chunk.sourceId, ruleIds: r.chunk.ruleIds, clause: r.chunk.clauseReference, passage: r.chunk.originalPassage, contentHash: r.chunk.contentHash });
      }
    }
    const findingStatus = engineSub.status === 'Supported by available official guidance'
      ? 'SUPPORTED'
      : engineSub.status === 'Conditionally supported' ? 'NEEDS_REVIEW' : 'ABSTAIN';
    subFindings.push({
      intent: intent.intent,
      engineStatus: engineSub.status,
      findingStatus,
      evidenceIds: (group?.results || []).map((r) => r.evidenceId).slice(0, 2),
      excerpt: group?.results?.[0] ? { evidenceId: group.results[0].evidenceId, passage: group.results[0].chunk.originalPassage.slice(0, 160) } : null,
    });
  }
  // Unsupported-demand remainder: a known ungroundable pattern that no intent
  // covers becomes its own explicit ABSTAIN sub-finding with a scoped statement.
  if (UNCERTAIN_PATTERNS.test(redacted)) {
    subFindings.push({
      intent: 'unsupported-demand',
      engineStatus: 'Needs official clarification',
      findingStatus: 'ABSTAIN',
      evidenceIds: [],
      excerpt: null,
      note: bn
        ? "CivicProof-এর সংগৃহীত উৎসের মধ্যে এই দাবির পক্ষে কোনো প্রমাণ পাওয়া যায়নি; অনুমান করা হবে না।"
        : "No supporting evidence was found in CivicProof's available source collection for this demand; nothing is assumed.",
    });
  }
  const anyAbstain = subFindings.some((f) => f.findingStatus === 'ABSTAIN');
  const allAbstain = subFindings.length > 0 && subFindings.every((f) => f.findingStatus === 'ABSTAIN');
  const overall = allAbstain ? 'ABSTAIN' : anyAbstain ? 'NEEDS_REVIEW' : subFindings.some((f) => f.findingStatus === 'NEEDS_REVIEW') ? 'NEEDS_REVIEW' : 'SUPPORTED';
  const parts = [bn
    ? 'আপনার প্রশ্নে একাধিক বিষয় আছে — প্রতিটি আলাদাভাবে যাচাই করা হয়েছে (নির্ধারিত ইঞ্জিন, কোনো মডেল উত্তর নয়):'
    : 'Your question contains several parts — each was evaluated independently by the deterministic engine (no model answer):'];
  for (const f of subFindings) {
    const label = INTENT_LABELS[f.intent] || [f.intent, f.intent];
    const head = (bn ? label[0] : label[1]) + ' — ' + f.findingStatus + ' (' + f.engineStatus + ')';
    parts.push('• ' + head);
    if (f.excerpt) parts.push('  [' + f.excerpt.evidenceId + '] ' + f.excerpt.passage + (f.excerpt.passage.length >= 160 ? '…' : ''));
    if (f.note) parts.push('  ' + f.note);
  }
  parts.push(bn
    ? 'একটি অংশ সমর্থিত হলেও পুরো উত্তর সমর্থিত হয় না। অফিসে লিখিতভাবে প্রযোজ্য নির্দেশনা জানতে অনুরোধ করুন। সব নিয়ম-ম্যাপিং খসড়া; বিশেষজ্ঞ পর্যালোচনা অপেক্ষমাণ।'
    : 'A supported part does not make the whole answer supported. Please ask the passport office in writing which instructions apply. All rule mappings are drafts pending specialist review.');
  return {
    mode: 'compound',
    findingStatus: overall,
    answer: defensiveScrub(parts.join('\n')),
    subFindings,
    claims: [],
    evidence: seenEvidence,
    clarificationQuestions: bn ? ['আপনার কোন বিষয়টি আগে সমাধান করতে চান?'] : ['Which part would you like to resolve first?'],
    language,
    confidence: 'low',
    engineStatus: engine.status,
    redactionCounts: counts,
    provider: config.provider,
    note: 'Compound question: sub-questions evaluated independently and deterministically; a supported sub-question cannot support the whole answer.',
  };
}

/**
 * @param {string} query raw citizen question
 * @param {Record<string,unknown>} [context] citizen context (tri-state)
 * @param {{call?:Function, config?:object, maxAttempts?:number}} [deps] test injection point; the
 *   injected call is a test double, never presented as runtime AI
 */
export async function answerQuery(query, context = {}, deps = {}) {
  const config = deps.config || resolveAIConfig();
  // 1 — validation
  if (typeof query !== 'string' || !query.trim() || query.length > 2000) {
    return { mode: 'gated', gate: 'invalid-query', findingStatus: 'ABSTAIN', answer: 'Enter a question between 1 and 2,000 characters.', claims: [], evidence: [], clarificationQuestions: [], language: 'en', confidence: 'low' };
  }
  // 2 — privacy redaction before anything leaves the pipeline
  const { redacted, counts } = redactForInference(query);
  const language = detectLanguage(query);
  const feeReference = answerFeeReference(redacted, language);
  if (feeReference) return feeReference;
  // 3 — deterministic engine result is computed first and stays authoritative
  const engine = checkDemand(query, context || {});
  // 4 — compound queries first: sub-questions are evaluated independently
  // (including unsupported demands), so a whole-query gate must not preempt
  // them. No model call; no cross-part support.
  const intentProbe = detectIntent(redacted);
  if (intentProbe.compound) {
    return await compoundAnswer({ redacted, language, context, engine, counts, config });
  }
  // 4b — uncertainty gate (single-intent): known uncertain patterns never reach a model
  if (engine.status === 'Needs official clarification' && /bank statement|bribe|ঘুষ|রাজনৈতিক সুপারিশ|social media|password|cash gift|DNA report|university recommendation/i.test(query)) {
    return {
      mode: 'gated', gate: 'uncertain-query', findingStatus: 'ABSTAIN',
      answer: bnMode(language)
        ? "CivicProof-এর সংগৃহীত উৎসের মধ্যে এই ধরনের দাবির পক্ষে কোনো প্রমাণ পাওয়া যায়নি; অনুমান করা হবে না। অফিসে লিখিতভাবে প্রযোজ্য নির্দেশনা জানতে অনুরোধ করুন।"
        : "No supporting evidence was found in CivicProof's available source collection for this kind of request; nothing is assumed. Ask the office in writing which instruction applies.",
      claims: [], evidence: [], clarificationQuestions: engine.nextAction ? [engine.nextAction] : [], language, confidence: 'low', engineStatus: engine.status,
    };
  }
  // 5 — retrieval
  const retrieval = await hybridRetrieve(await getIndex(), redacted, { topK: 4 });
  const evidence = retrieval.results.map((r) => ({ evidenceId: r.evidenceId, sourceId: r.chunk.sourceId, ruleIds: r.chunk.ruleIds, clause: r.chunk.clauseReference, passage: r.chunk.originalPassage, contentHash: r.chunk.contentHash }));
  // 6 — evidence gate: without evidence there is nothing to ground on
  if (!evidence.length) {
    return {
      mode: 'gated', gate: 'no-evidence', findingStatus: 'ABSTAIN',
      answer: offlineAnswer(redacted, [], language),
      claims: [], evidence: [], clarificationQuestions: [bnMode(language) ? 'আপনার প্রশ্নটি কি পাসপোর্ট রি-ইস্যু বা সংশোধন সম্পর্কিত? স্পষ্ট করে লিখুন।' : 'Is your question about passport re-issue or correction? Please rephrase specifically.'],
      language, confidence: 'low', engineStatus: engine.status,
    };
  }
  const rulesById = new Map(rules.map((r) => [r.id, r]));
  const sourcesById = new Map(sources.map((s) => [s.id, s]));
  const contextChunks = retrieval.results.map((r) => r.chunk);

  // 7 — provider: live inference, or labeled offline fallback. An injected
  // test call IS the provider for its test (clearly labeled in the suite);
  // otherwise availability follows the honest provider status contract.
  const status = await providerStatus(config);
  // Only internal callers (e.g. a bounded live benchmark) can lower the attempt cap.
  const maxAttempts = Number.isSafeInteger(deps.maxAttempts) ? Math.max(0, Math.min(2, deps.maxAttempts)) : 2;
  const usable = maxAttempts > 0 && (!!deps.call || (status.available && config.enabled));
  // Why live inference is unavailable (if it is) — surfaced honestly in the
  // offline response so a protection-blocked paid path is clearly labeled.
  const offlineReason = usable ? '' : (maxAttempts === 0 ? 'model attempt budget exhausted' : (status.available ? '' : status.reason));
  let mode = 'offline';
  let parsed = null;
  let attempts = 0;
  let lastError = '';
  if (usable) {
    // Outbound privacy guard: the final boundary before external inference.
    // Fail-closed — a blocked prompt means labeled offline mode, never a
    // silent downgrade of privacy.
    const userContent = `Citizen question (redacted): ${redacted}\n\nEvidence:\n${buildEvidenceContext(retrieval.results)}\n\nDeterministic engine status for this request: ${engine.status}. Do not contradict it.`;
    const guarded = await guardOutbound(userContent);
    if (!guarded.allowed) {
      return {
        mode: 'offline', gate: 'privacy-guard', findingStatus: computeFindingStatus({ mode, renderable: [], engineStatus: engine.status }),
        answer: offlineAnswer(redacted, retrieval.results, language),
        claims: [], evidence,
        clarificationQuestions: [],
        language, confidence: 'low', engineStatus: engine.status,
        redactionCounts: counts, provider: config.provider, attempts: 0,
        note: guarded.blockedReason,
      };
    }
    const messages = [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: guarded.text },
    ];
    const call = deps.call || chatCompletion;
    let retry = 0;
    while (retry < maxAttempts && !parsed) {
      // Every real model attempt (including retries) consumes the separate
      // LLM budget — global when a shared store is configured, per-instance
      // otherwise, honestly labeled. Test doubles are not model calls.
      if (!deps.call) {
        const budget = await consumeBudget({ kind: 'llm', limits: config.limits, provider: config.provider });
        if (!budget.allowed) {
          lastError = budget.reason === 'distributed-protection-required'
            ? 'paid provider not activated: distributed spending protection (Upstash Redis) is not configured or unreachable'
            : 'daily LLM budget exhausted (' + budget.scope + ')';
          break;
        }
      }
      attempts += 1;
      retry += 1;
      try {
        const raw = await call(messages, config);
        parsed = AnswerSchema.parse(extractJSON(raw));
      } catch (err) {
        lastError = 'Provider transport or structured-response validation failed';
        if (retry === 1) {
          messages.push({ role: 'user', content: 'Your previous output was not valid JSON in the required shape. Respond again with ONLY the JSON object.' });
        }
      }
    }
    if (parsed) mode = 'live';
  }

  if (mode === 'offline') {
    // Deterministic offline answer from retrieval; every line is a passage.
    // The note states WHY inference was unavailable (provider status or
    // budget/protection block) so a protection-blocked paid provider is
    // always clearly labeled, never silently degraded.
    const why = offlineReason || lastError;
    return {
      mode: 'offline',
      findingStatus: computeFindingStatus({ mode, renderable: [], engineStatus: engine.status }),
      answer: offlineAnswer(redacted, retrieval.results, language),
      // Retrieved passages are not validated claims answering the question.
      claims: [],
      evidence, clarificationQuestions: [], language, confidence: 'medium', engineStatus: engine.status,
      redactionCounts: counts, provider: config.provider, attempts,
      note: 'External model inference unavailable' + (why ? ' — ' + why : '') + '; deterministic retrieval summary only.',
    };
  }

  // 8 — claim-level and citation validation (scope-aware, condition-aware).
  const validated = validateAnswer(parsed, contextChunks, rulesById, sourcesById, {
    context: context || {},
    scopeServices: retrieval.meta.services,
  });
  const renderable = validated.renderable;
  // 9 — unconditional deterministic authority: when the engine holds a
  // request for official clarification, the ENTIRE model contribution is
  // discarded — no claim, conditional or not, and no reported confidence
  // level can soften an abstention. Evidence still ships informationally.
  if (engine.status === 'Needs official clarification') {
    return {
      mode: 'gated', gate: 'engine-authority', findingStatus: 'ABSTAIN',
      answer: composeAnswer({ renderable: [], evidence, language, engineStatus: engine.status }),
      claims: [], rejectedClaims: validated.rejected,
      evidence,
      clarificationQuestions: sanitizeQuestions(parsed.clarificationQuestions),
      language, confidence: 'low', engineStatus: engine.status,
      note: 'The deterministic engine holds this request for official clarification; model output cannot override an engine abstention regardless of reported confidence.',
    };
  }
  // 10 — the final visible answer is composed deterministically from the
  // validated claim set; rejected claim text can never appear anywhere.
  const findingStatus = computeFindingStatus({ mode, renderable, engineStatus: engine.status });
  const notes = [];
  if (validated.rejected.length) notes.push(validated.rejected.length + ' model claim(s) rejected by evidence validation and removed from this response.');
  if (renderable.some((c) => c.validation === 'condition-unconfirmed')) notes.push(bnMode(language) ? 'কিছু শর্ত আপনার দেওয়া তথ্যে নিশ্চিত নয় — সেই দাবি শর্তসাপেক্ষ দেখানো হয়েছে।' : 'Some conditions are not confirmed by your stated circumstances — those claims are shown as conditional.');
  if (!renderable.length) notes.push('No model claim passed validation; the response was composed deterministically from retrieved evidence.' + (lastError ? ' ' + lastError : ''));
  return {
    mode: 'live',
    findingStatus,
    answer: composeAnswer({ renderable, evidence, language, engineStatus: engine.status }),
    claims: renderable.map((c) => ({
      text: defensiveScrub(c.text), evidenceIds: c.evidenceIds, verdict: c.verdict, validation: c.validation,
      ...(c.exceptions ? { exceptions: c.exceptions } : {}), ...(c.unconfirmedRules ? { unconfirmedRules: c.unconfirmedRules } : {}),
    })),
    rejectedClaims: validated.rejected,
    evidence,
    clarificationQuestions: sanitizeQuestions(parsed.clarificationQuestions),
    language,
    confidence: findingStatus === 'SUPPORTED' ? 'medium' : 'low',
    engineStatus: engine.status,
    redactionCounts: counts,
    provider: config.provider,
    chatModel: getVerification().verifiedModel || null,
    attempts,
    validation: { supported: validated.supportedCount, conditional: validated.conditionalCount, invalid: validated.invalidCount, invalidCitations: validated.invalidCitations },
    note: notes.join(' ') || undefined,
  };
}
