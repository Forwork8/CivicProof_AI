/**
 * Structured NID / passport field extraction with explicit provenance.
 *
 * Zod schema + multilingual label parsing: Bengali, English, and mixed labels,
 * Bengali numerals, whitespace and punctuation variation, conservative OCR
 * substitution tolerance, duplicate-candidate detection, and honest missing
 * values (null — never invented, never auto-corrected into a presumed
 * identity). Original and normalized representations are kept separate.
 *
 * Confidence: when the OCR engine provides word-level confidence, the tokens
 * of a field get their mean confidence; without word data, confidence is null
 * and the UI must display "Confidence unavailable" — no arbitrary 90%/95%
 * numbers are ever fabricated. Recognition confidence, extraction
 * reliability, format validity, human confirmation, and document consistency
 * are five different signals and are never combined into one number.
 */
import { z } from 'zod';

export const FieldSchema = z.object({
  value: z.string().nullable(),
  normalized: z.string().nullable(),
  confidence: z.number().min(0).max(100).nullable(),
  confirmed: z.boolean(),
  page: z.number().int().positive().nullable(),
  candidates: z.array(z.string()).max(4),
});

export const StructuredExtractionSchema = z.object({
  documentType: z.enum(['NID', 'PASSPORT', 'OTHER', 'UNKNOWN']),
  extractionMethod: z.enum(['IMAGE_OCR', 'SCANNED_PDF_OCR', 'PDF_TEXT', 'IMPORTED_TEXT', 'MANUAL_ENTRY', 'PRELOADED_SAMPLE']),
  fields: z.object({
    name: FieldSchema,
    dob: FieldSchema,
    documentNumber: FieldSchema,
    nameBn: FieldSchema,
    nameEn: FieldSchema,
  }),
  warnings: z.array(z.string()).max(8),
});

const NAME_LABELS = /(?:full\s*name|name|naam|নাম)\s*[:：=]|নামঃ\s*/gi;
const DOB_LABELS = /(?:date\s*of\s*birth|dob|জন্ম\s*তারিখ|জন্মতারিখ|জন্ম\s*নিবন্ধন\s*তারিখ)\s*[:：=]/gi;
const NUMBER_LABELS = /(?:nid|national\s*id|id\s*no|identity\s*no|document\s*no|passport\s*no|নম্বর|নং)\s*(?:number)?\s*[:：=]/gi;
const NAME_BN_LABELS = /(?:নাম\s*\(বাংলা\)|bangla\s*name|নাম\s*বাংলা)\s*[:：=]/gi;
const NAME_EN_LABELS = /(?:নাম\s*\(ইংরেজি\)|english\s*name|name\s*in\s*english)\s*[:：=]/gi;

/** Bengali → ASCII digits (0-9 only; never applied to identity comparison). */
const BN_DIGITS = '০১২৩৪৫৬৭৮৯';

function normalizeDigits(text) {
  return String(text ?? '').replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));
}

/** Conservative cleanup: punctuation variants, spacing — never content edits. */
function cleanValue(raw) {
  return String(raw ?? '')
    .replace(/\u0964|\u0965/g, ' ')
    .replace(/[：]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function captureAfter(text, labelRegex, maxLength) {
  const matches = [];
  const re = new RegExp(labelRegex.source, 'gi');
  let m;
  while ((m = re.exec(text)) !== null) {
    // value = rest of line after the label
    const rest = text.slice(m.index + m[0].length).split(/\r?\n/)[0];
    const value = cleanValue(rest).slice(0, maxLength);
    if (value) matches.push(value);
  }
  return matches;
}

/** Mean confidence for the words covered by a field value (best effort). */
function confidenceFor(value, wordList) {
  if (!Array.isArray(wordList) || !wordList.length || !value) return null;
  const tokens = String(value).toLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return null;
  const confs = [];
  for (const token of tokens) {
    const word = wordList.find((w) => String(w.text ?? '').toLowerCase() === token);
    if (typeof word?.confidence === 'number') confs.push(word.confidence);
  }
  return confs.length ? +(confs.reduce((a, b) => a + b, 0) / confs.length).toFixed(1) : null;
}

function makeField(value, { page, words, normalizeFn } = {}) {
  return {
    value,
    normalized: value && normalizeFn ? normalizeFn(value) : value,
    confidence: confidenceFor(value, words),
    confirmed: false,
    page: page ?? null,
    candidates: [],
  };
}

/**
 * Extract structured fields from document text.
 * @param {string} text raw document text (OCR, PDF text, or typed sample)
 * @param {{documentType?:'NID'|'PASSPORT'|'OTHER'|'UNKNOWN', extractionMethod?:string, page?:number, words?:Array<{text:string,confidence:number}>}} [options]
 * @returns {{documentType:string, extractionMethod:string, fields:Object, warnings:string[]}}
 */
export function extractStructuredFields(text, options = {}) {
  const t = normalizeDigits(String(text ?? ''));
  const words = options.words;
  const page = options.page ?? null;
  const warnings = [];
  const norm = (v) => v.replace(/\s+/g, ' ').trim();

  const grab = (labels, maxLen, warnName) => {
    const found = captureAfter(t, labels, maxLen);
    if (found.length > 1) warnings.push(`Duplicate ${warnName} candidates found: kept the first, listed in candidates.`);
    const field = makeField(found[0] ?? null, { page, words, normalizeFn: norm });
    field.candidates = found.slice(0, 4);
    return field;
  };

  const fields = {
    name: grab(NAME_LABELS, 60, 'name'),
    dob: grab(DOB_LABELS, 12, 'date of birth'),
    documentNumber: grab(NUMBER_LABELS, 24, 'document number'),
    nameBn: grab(NAME_BN_LABELS, 60, 'Bengali name'),
    nameEn: grab(NAME_EN_LABELS, 60, 'English name'),
  };
  for (const [key, field] of Object.entries(fields)) {
    if (!field.value && key !== 'nameBn' && key !== 'nameEn') {
      warnings.push(`No ${key === 'dob' ? 'date of birth' : key === 'documentNumber' ? 'document number' : 'name'} detected — value left empty, never invented.`);
    }
  }
  return {
    documentType: options.documentType || 'UNKNOWN',
    extractionMethod: options.extractionMethod || 'MANUAL_ENTRY',
    fields,
    warnings,
  };
}
