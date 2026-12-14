/**
 * Document-type classification (NID / Passport / Other / Unknown) from
 * multiple observable signals: document headings, expected field labels,
 * document-specific vocabulary (including a self-declared "Document Type:"
 * line, which the shipped synthetic samples print), and structural patterns.
 *
 * The upload slot is never a classification signal - if the citizen uploads a
 * passport into the NID slot, the classifier reports the mismatch. A
 * classification result is NEVER evidence that a document is fictional or
 * authentic, and the system never claims counterfeit or fraud detection.
 *
 * Honesty contract (v2.7.0, independent-review fix):
 *  - A type is only reported when the text carries identifying evidence
 *    (NID or passport signals scoring at least 3 and beating the other type).
 *  - Text with structure but no identifying vocabulary is NOT guessed as
 *    "another document type": it returns UNKNOWN with a clear uncertainty
 *    note, and no slot-mismatch warning is raised for it.
 *  - The shipped sample images ("FICTIONAL NID SAMPLE", "Document Type: NID",
 *    "National Identity Card") classify as their true type; a warning is
 *    reserved for genuinely conflicting evidence.
 */

export const DOCUMENT_TYPES = Object.freeze(['NID', 'PASSPORT', 'OTHER', 'UNKNOWN']);

const NID_SIGNALS = [
  { pattern: /জাতীয়\s*পরিচয়পত্র|জাতীয় পরিচয় পত্র/i, weight: 3, label: 'Bengali NID heading' },
  // v2.7.0: an explicit English identity-card heading is the same strength of
  // evidence as the Bengali heading (the benchmark fixtures print it). An
  // explicit document heading outranks scattered vocabulary.
  { pattern: /national\s+identity\s+card/i, weight: 3, label: 'English NID heading' },
  { pattern: /national\s*identity(?:\s*card)?|\bnid\b|national\s*id\b/i, weight: 2, label: 'NID vocabulary' },
  { pattern: /document\s*type\s*[:：-]*\s*(?:national\s*id|nid)\b/i, weight: 3, label: 'declared document type: NID' },
  { pattern: /জন্ম\s*নিবন্ধন|birth\s*registration|\bbrc\b/i, weight: 2, label: 'birth registration vocabulary' },
  { pattern: /(?:[০-৯\d][ ০-৯\u00A0]?){5,16}[০-৯\d]/, weight: 1, label: 'NID-length digit sequence' },
];

const PASSPORT_SIGNALS = [
  { pattern: /পাসপোর্ট|passport/i, weight: 3, label: 'passport vocabulary' },
  { pattern: /republic\s*of\s*bangladesh/i, weight: 2, label: 'passport heading' },
  { pattern: /\bP<[A-Z]{2}/, weight: 3, label: 'MRZ pattern' },
  { pattern: /\b[A-Z]{1,2}\d{6,8}\b/, weight: 1, label: 'passport-number pattern' },
  { pattern: /mrp|machine\s*readable/i, weight: 2, label: 'MRP vocabulary' },
  { pattern: /document\s*type\s*[:：-]*\s*passport\b/i, weight: 3, label: 'declared document type: Passport' },
];

const STRUCTURE_SIGNALS = [
  { pattern: /(?:name|নাম)\s*[:：]/i, weight: 1, label: 'name label' },
  { pattern: /(?:date of birth|dob|জন্ম\s*তারিখ|জন্মতারিখ)\s*[:：]/i, weight: 1, label: 'date-of-birth label' },
  { pattern: /synthetic/i, weight: 1, label: 'synthetic watermark' },
];

function score(signals, text) {
  const matched = signals.filter((s) => s.pattern.test(text));
  return { total: matched.reduce((sum, s) => sum + s.weight, 0), matched };
}

/**
 * @param {string} text extracted document text
 * @param {{uploadSlot?:'nid'|'passport'}} [options]
 * @returns {{documentType:'NID'|'PASSPORT'|'OTHER'|'UNKNOWN', signals:string[], scores:{nid:number,passport:number,structure:number}, mismatchWarning:string|null, uncertainty:string|null}}
 */
export function classifyDocument(text, options = {}) {
  const t = String(text ?? '');
  const nid = score(NID_SIGNALS, t);
  const passport = score(PASSPORT_SIGNALS, t);
  const structure = score(STRUCTURE_SIGNALS, t);
  let documentType = 'UNKNOWN';
  let uncertainty = null;
  if (nid.total >= 3 && nid.total > passport.total) {
    documentType = 'NID';
  } else if (passport.total >= 3 && passport.total > nid.total) {
    documentType = 'PASSPORT';
  } else if (nid.total >= 3 && passport.total >= 3) {
    // Genuinely conflicting identity evidence: both types are strongly
    // indicated. Report uncertainty instead of guessing.
    documentType = 'UNKNOWN';
    uncertainty = 'The text carries both NID and passport evidence (NID signals ' + nid.total + ', passport signals ' + passport.total + ') - the document type cannot be determined automatically. Review the original document.';
  } else if (nid.total > 0 || passport.total > 0) {
    // Weak identity evidence only (1-2 points): below the reporting bar.
    uncertainty = 'Only weak type evidence was found (NID signals ' + nid.total + ', passport signals ' + passport.total + ') - the document type is uncertain. Never guessed; confirm from the original document.';
  } else if (structure.total >= 2) {
    // Structure without any identifying vocabulary: honest unknown, never
    // "looks like another document type".
    uncertainty = 'No NID or passport evidence was found in the recognized text (only generic labels) - the document type is uncertain.';
  } else if (t.trim().length > 0) {
    uncertainty = 'No recognizable document structure or type vocabulary was found - the document type is uncertain.';
  }
  const signals = [...nid.matched, ...passport.matched, ...structure.matched].map((s) => s.label);
  let mismatchWarning = null;
  if (options.uploadSlot) {
    const expected = options.uploadSlot === 'nid' ? 'NID' : 'PASSPORT';
    // A warning is raised ONLY for confident, non-conflicting evidence of a
    // different type - never for an honest UNKNOWN (uncertainty is reported
    // separately, and asking the human to double-check covers the rest).
    if (documentType !== 'UNKNOWN' && documentType !== expected) {
      mismatchWarning = 'Uploaded as ' + expected + ' but the text looks like ' + documentType + '.';
    }
  }
  return {
    documentType,
    signals,
    scores: { nid: nid.total, passport: passport.total, structure: structure.total },
    mismatchWarning,
    uncertainty,
  };
}
