/**
 * Document data lifecycle: extraction-method provenance and storage rules.
 *
 * Every extracted field carries an explicit provenance label. Direct PDF text
 * and typed samples are NEVER presented as live image OCR. Raw sensitive
 * values stay transient in memory; only masked structured findings persist.
 */

export const EXTRACTION_METHODS = Object.freeze({
  IMAGE_OCR: 'IMAGE_OCR',
  SCANNED_PDF_OCR: 'SCANNED_PDF_OCR',
  PDF_TEXT: 'PDF_TEXT',
  IMPORTED_TEXT: 'IMPORTED_TEXT',
  MANUAL_ENTRY: 'MANUAL_ENTRY',
  PRELOADED_SAMPLE: 'PRELOADED_SAMPLE',
});

export const METHOD_LABELS = Object.freeze({
  IMAGE_OCR: { en: 'Live image OCR', bn: 'লাইভ ইমেজ OCR' },
  SCANNED_PDF_OCR: { en: 'Scanned PDF OCR', bn: 'স্ক্যান করা PDF OCR' },
  PDF_TEXT: { en: 'Direct PDF text', bn: 'PDF-এর সরাসরি টেক্সট' },
  IMPORTED_TEXT: { en: 'Imported text file', bn: 'ইমপোর্ট করা টেক্সট ফাইল' },
  MANUAL_ENTRY: { en: 'Manual entry', bn: 'নিজ হাতে লেখা' },
  PRELOADED_SAMPLE: { en: 'Preloaded typed sample', bn: 'প্রি-লোড করা টাইপ নমুনা' },
});

/** Bilingual label for the UI. */
export function methodLabel(method, bn = false) {
  const entry = METHOD_LABELS[method];
  return entry ? (bn ? entry.bn : entry.en) : method;
}

/**
 * Storage boundary contract:
 *  - Raw document bytes, raw OCR text and full identifiers: transient memory
 *    only, dropped on clear; never in localStorage, URLs or exports.
 *  - Session persistence (sessionStorage): masked or minimal structured
 *    findings only.
 *  - Masking is a display safeguard, not encryption or authorization.
 */
export const STORAGE_BOUNDARY = Object.freeze({
  transient: ['document bytes', 'raw OCR text', 'full identifiers', 'object URLs'],
  sessionOnly: ['masked field values', 'confirmation states', 'comparison findings', 'timeline notes'],
  never: ['server-side case records', 'localStorage identifiers', 'URL parameters'],
});
