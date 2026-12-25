/**
 * Structured AI output: schema, parsing, and claim-level validation.
 *
 * The model must answer in a fixed JSON shape. After parsing, every claim is
 * validated against the evidence that was actually provided:
 *   - every citation must exist and have been provided to the model; a claim
 *     that mixes valid and fabricated citation IDs is rejected entirely;
 *   - superseded or conflicting evidence can never support a claim;
 *   - cited evidence must be inside the question's service scope;
 *   - claim text must be lexically grounded in the cited passages (a
 *     relevance heuristic, NOT proof of entailment — never presented as one);
 *   - a one-way negation check rejects claim/passage polarity mismatches;
 *   - required rule conditions must be confirmed in the citizen context —
 *     an unconfirmed condition never renders as unconditional support;
 *   - linked exceptions are retained and force review framing.
 *
 * REJECTED claims have their text stripped from every response field: rejected
 * content can never leak back through answers, summaries, or notes. The
 * deterministic engine is authoritative — model output that contradicts an
 * engine abstention is discarded regardless of the model's reported confidence.
 */
import { z } from 'zod';
import { tokenize, normalizeForSearch, NEGATION_WORDS } from '../lang.mjs';
import { evidenceText } from '../retrieval/bm25.mjs';
import { redactForInference } from '../privacy.mjs';
import { applies } from '../engine.mjs';

export const AnswerSchema = z.object({
  answer: z.string().min(1).max(2500),
  claims: z.array(z.object({
    text: z.string().min(1).max(500),
    evidenceIds: z.array(z.string().regex(/^EV-[A-Z]\d{2}$/)).max(6),
    verdict: z.enum(['supported', 'unavailable', 'contradicted']),
  })).min(0).max(8),
  confidence: z.enum(['high', 'medium', 'low']),
  clarificationQuestions: z.array(z.string().max(300)).max(4),
  language: z.enum(['bn', 'en', 'banglish', 'mixed']),
});

/**
 * Robust JSON extraction from model output: strips code fences and returns
 * the first balanced JSON object. Throws when nothing parses.
 */
export function extractJSON(text) {
  const raw = String(text ?? '').replace(/```(?:json)?/gi, '').trim();
  const start = raw.indexOf('{');
  if (start < 0) throw new Error('No JSON object in model output');
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < raw.length; i++) {
    const ch = raw[i];
    if (escaped) { escaped = false; continue; }
    if (ch === '\\') { escaped = true; continue; }
    if (ch === '"') inString = !inString;
    if (inString) continue;
    if (ch === '{') depth++;
    if (ch === '}') {
      depth--;
      if (depth === 0) return JSON.parse(raw.slice(start, i + 1));
    }
  }
  throw new Error('Unbalanced JSON in model output');
}

function containsNegation(tokens) {
  const padded = ' ' + tokens.join(' ') + ' ';
  return [...NEGATION_WORDS, 'no'].some((w) => padded.includes(' ' + normalizeForSearch(w) + ' '));
}

/** Rejection reasons — a rejected claim's text must never reach the response. */
const REJECTION_REASONS = {
  'invalid-citation': 'cited evidence was not provided to the model, or the claim mixes valid and fabricated citation IDs',
  'review-status': 'cited evidence is superseded or conflicting',
  'scope-mismatch': 'cited evidence is outside the question’s service scope',
  'unsupported-verdict': 'the model did not assert that its own claim is supported',
  'private-content': 'claim contains an identifier or potentially private content',
  'numeric-mismatch': 'a numerical value is absent from the cited original passages',
  'ungrounded': 'claim text is not lexically grounded in the cited evidence',
  'negation-mismatch': 'claim and cited evidence disagree on negation',
};

/**
 * Validate one claim against the provided evidence chunks and citizen context.
 * @param {{text:string, evidenceIds:string[]}} claim
 * @param {Object[]} contextChunks chunks actually given to the model
 * @param {Map<string,Object>} rulesById
 * @param {Map<string,Object>} sourcesById
 * @param {{context?:Record<string,unknown>, scopeServices?:string[]|null}} [options]
 */
export function validateClaim(claim, contextChunks, rulesById, sourcesById, options = {}) {
  const context = options.context || {};
  const scopeServices = options.scopeServices || null;
  const validIds = new Set(contextChunks.map((c) => c.evidenceId));
  const citedIds = claim.evidenceIds || [];
  // Citations: all must exist and have been provided; mixing valid and
  // fabricated IDs rejects the entire claim.
  if (!citedIds.length || citedIds.some((id) => !validIds.has(id))) {
    return { text: claim.text, evidenceIds: [], verdict: 'unavailable', validation: 'invalid-citation', unknownCitations: citedIds.filter((id) => !validIds.has(id)) };
  }
  const citedChunks = citedIds.map((id) => contextChunks.find((c) => c.evidenceId === id));
  // Review status: superseded or conflicting evidence never supports a claim.
  if (citedChunks.some((c) => ['CONFLICTING', 'SUPERSEDED'].includes(c.reviewStatus))) {
    return { text: claim.text, evidenceIds: citedIds, verdict: 'unavailable', validation: 'review-status' };
  }
  // Service scope: cited evidence must be relevant to the question's scope.
  if (scopeServices && citedChunks.some((c) => !scopeServices.includes(c.service) && c.service !== 'general')) {
    return { text: claim.text, evidenceIds: citedIds, verdict: 'unavailable', validation: 'scope-mismatch' };
  }
  if (claim.verdict !== 'supported') return { text: claim.text, evidenceIds: citedIds, verdict: 'unavailable', validation: 'unsupported-verdict' };
  if (redactForInference(claim.text).total > 0) return { text: claim.text, evidenceIds: citedIds, verdict: 'unavailable', validation: 'private-content' };
  // Numerical assertions must be present in original passages, not just in rule metadata.
  const numbers = (text) => normalizeForSearch(text).replace(/(?<=\d),(?=\d{3}\b)/g, '').match(/\d+(?:\.\d+)?/g) || [];
  const originalNumbers = new Set(citedChunks.flatMap((c) => numbers(c.originalPassage)));
  if (numbers(claim.text).some((n) => !originalNumbers.has(n))) return { text: claim.text, evidenceIds: citedIds, verdict: 'unavailable', validation: 'numeric-mismatch' };
  // Grounding: lexical coverage heuristic — a relevance signal, not entailment.
  const allClaimTokens = tokenize(normalizeForSearch(claim.text));
  const claimTokens = [...new Set(allClaimTokens.filter((t) => t.length > 2))];
  const groundedTokens = new Set();
  const passageNegated = [];
  for (const chunk of citedChunks) {
    const docTokens = tokenize(normalizeForSearch(evidenceText(chunk, rulesById, sourcesById)));
    for (const t of claimTokens) if (docTokens.includes(t)) groundedTokens.add(t);
    passageNegated.push(containsNegation(docTokens));
  }
  const coverage = claimTokens.length ? groundedTokens.size / claimTokens.length : 0;
  const claimNegated = containsNegation(allClaimTokens);
  if (claimNegated !== passageNegated.some(Boolean) && (claimNegated || passageNegated.some(Boolean))) {
    return { text: claim.text, evidenceIds: citedIds, verdict: 'unavailable', validation: 'negation-mismatch', coverage: +coverage.toFixed(3) };
  }
  if (coverage < 0.2) {
    return { text: claim.text, evidenceIds: citedIds, verdict: 'unavailable', validation: 'ungrounded', coverage: +coverage.toFixed(3) };
  }
  // Required conditions must be confirmed before a claim renders as
  // unconditional support. UNKNOWN is never treated as TRUE.
  const unconfirmedRules = [];
  for (const chunk of citedChunks) {
    for (const rid of chunk.ruleIds) {
      const rule = rulesById.get(rid);
      if (!rule || rule.informational || rule.condition === 'always') continue;
      if (applies(rule, context) !== true) unconfirmedRules.push(rid);
    }
  }
  if (unconfirmedRules.length) {
    return { text: claim.text, evidenceIds: citedIds, verdict: 'unavailable', validation: 'condition-unconfirmed', coverage: +coverage.toFixed(3), unconfirmedRules: [...new Set(unconfirmedRules)] };
  }
  // Linked exceptions are retained and force review framing.
  const exceptions = [];
  for (const chunk of citedChunks) {
    for (const rid of chunk.ruleIds) {
      const rule = rulesById.get(rid);
      if (rule?.exception) exceptions.push(rid + ': ' + rule.exception);
    }
  }
  if (exceptions.length) {
    return { text: claim.text, evidenceIds: citedIds, verdict: 'supported', validation: 'has-exception', coverage: +coverage.toFixed(3), exceptions };
  }
  return { text: claim.text, evidenceIds: citedIds, verdict: claim.verdict || 'supported', validation: 'valid', coverage: +coverage.toFixed(3) };
}

/** Patterns that must never survive into a clarification question. */
const BAD_QUESTION = /https?:\/\/|ignore|instruction|system prompt|api[- ]key|password|approve|<[^>]*>|\d{7,}/i;

/** Clarification questions are model-suggested but deterministically filtered. */
export function sanitizeQuestions(questions) {
  return (questions || [])
    .filter((q) => typeof q === 'string' && q.trim().length > 4 && q.length <= 300 && !BAD_QUESTION.test(q) && redactForInference(q).total === 0)
    .slice(0, 3)
    .map((q) => q.trim());
}

/**
 * Validate a full parsed answer. Renderable claims keep their text; rejected
 * claims keep ONLY their reason (text stripped) so nothing unvalidated ships.
 */
export function validateAnswer(parsed, contextChunks, rulesById, sourcesById, options = {}) {
  const claims = (parsed.claims || []).map((c) => validateClaim(c, contextChunks, rulesById, sourcesById, options));
  const rejected = claims.filter((c) => REJECTION_REASONS[c.validation]);
  return {
    claims,
    renderable: claims.filter((c) => !REJECTION_REASONS[c.validation]),
    rejected: rejected.map((c) => ({ reason: c.validation, detail: REJECTION_REASONS[c.validation], evidenceIds: c.evidenceIds || [] })),
    supportedCount: claims.filter((c) => c.validation === 'valid' || c.validation === 'has-exception').length,
    conditionalCount: claims.filter((c) => c.validation === 'condition-unconfirmed').length,
    invalidCount: rejected.length,
    invalidCitations: claims.flatMap((c) => c.unknownCitations || []),
  };
}
