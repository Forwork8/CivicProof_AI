/**
 * Document intelligence suite: file validation, classification, structured
 * extraction (multilingual, honest confidence), six-state comparison,
 * masking, provenance lifecycle, and quality heuristics.
 */
import { validateFileInput, signatureOf, FILE_LIMITS } from '../../lib/civic/documents/validation.mjs';
import { classifyDocument } from '../../lib/civic/documents/classify.mjs';
import { extractStructuredFields, StructuredExtractionSchema } from '../../lib/civic/documents/fields.mjs';
import { compareField, compareDocuments, comparisonForAssistant, COMPARISON_STATES } from '../../lib/civic/documents/compare.mjs';
import { maskNid, maskPassport, maskPhone, maskReference } from '../../lib/civic/documents/mask.mjs';
import { EXTRACTION_METHODS, methodLabel } from '../../lib/civic/documents/lifecycle.mjs';
import { assessImageQuality, luminanceGrid } from '../../lib/civic/documents/quality.mjs';

const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const jpegBytes = new Uint8Array([255, 216, 255, 224]);
const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]);

export function run(add) {
  // ── File validation ────────────────────────────────────────────────────
  add('DOC-VAL-01', 'file validation', 'png', signatureOf(pngBytes), 'PNG magic bytes recognized');
  add('DOC-VAL-01b', 'file validation', 'jpeg', signatureOf(jpegBytes), 'JPEG magic bytes recognized');
  add('DOC-VAL-02', 'file validation', 'pdf', signatureOf(pdfBytes), 'PDF magic bytes recognized');
  add('DOC-VAL-03', 'file validation', 'unknown', signatureOf(new Uint8Array([1, 2, 3, 4])), 'unknown content flagged');
  add('DOC-VAL-04', 'file validation', true, validateFileInput({ mime: 'image/png', size: 1000, bytes: pngBytes, dimensions: { width: 600, height: 400 } }).ok, 'valid PNG accepted');
  add('DOC-VAL-05', 'file validation', true, validateFileInput({ mime: 'image/jpeg', size: 1000, bytes: pngBytes }).ok === false, 'signature mismatch rejected (PNG renamed to JPEG)');
  add('DOC-VAL-06', 'file validation', true, validateFileInput({ mime: 'text/plain', size: 1000, bytes: pdfBytes }).ok === false, 'PDF renamed to .txt rejected');
  add('DOC-VAL-07', 'file validation', true, validateFileInput({ mime: 'image/png', size: FILE_LIMITS.maxBytes + 1, bytes: pngBytes }).ok === false, 'oversized file rejected');
  add('DOC-VAL-08', 'file validation', true, validateFileInput({ mime: 'image/png', size: 10, bytes: pngBytes, dimensions: { width: 30, height: 30 } }).ok === false, 'degenerate tiny image rejected');
  add('DOC-VAL-09', 'file validation', true, validateFileInput({ mime: 'image/png', size: 10, bytes: pngBytes, dimensions: { width: 9000, height: 9000 } }).ok === false, 'canvas-busting dimensions rejected');
  add('DOC-VAL-10', 'file validation', true, validateFileInput({ mime: 'application/pdf', size: 1000, bytes: pdfBytes, pdfPages: 6 }).ok === false, 'PDF page bound enforced');
  add('DOC-VAL-11', 'file validation', true, validateFileInput({ mime: 'text/plain', size: 10, bytes: new Uint8Array([104, 105]), extractedChars: FILE_LIMITS.maxExtractedChars + 1 }).ok === false, 'extracted character bound enforced');

  // ── Classification ─────────────────────────────────────────────────────
  const nidText = 'SYNTHETIC\nজাতীয় পরিচয়পত্র\nনাম: আমিনা রহমান\nজন্ম তারিখ: ১৯৯৮-০৪-১২\nNID: 1998745612345';
  const passportText = 'REPUBLIC OF BANGLADESH\nPASSPORT\nName: Amina Rahman\nDate of Birth: 1998-04-12\nPassport No: BP1234567\nP<BGDBTAHMAN<<AMINA';
  // The ACTUAL text Tesseract (eng+ben) recognizes on the shipped
  // public/samples/synthetic-nid.png — captured from a real OCR run, frozen
  // here so the shipped sample can never drift from the classifier contract.
  const shippedNidOcrText = `CIVICPROOF / FICTIONAL NID SAMPLE

Name: Amina Rahman

Date of Birth: 1998-04-12

Document Type: NID

Document ID: DEMO-NID-001

SYNTHETIC - NOT A REAL GOVERNMENT DOCUMENT
No seal. No official ID. For software testing only.`;
  const shippedPassportOcrText = `CIVICPROOF / FICTIONAL PASSPORT SAMPLE
Name: Amina Rahaman

Date of Birth: 1998-04-12

Document Type: Passport

Document ID: DEMO-PASSPORT-001

SYNTHETIC - NOT A REAL GOVERNMENT DOCUMENT
No seal. No official ID. For software testing only.`;
  add('DOC-CLS-01', 'classification', 'NID', classifyDocument(nidText).documentType, 'Bengali NID heading + NID vocabulary');
  add('DOC-CLS-02', 'classification', 'PASSPORT', classifyDocument(passportText).documentType, 'passport vocabulary + MRZ');
  add('DOC-CLS-03', 'classification', 'UNKNOWN', classifyDocument('random shopping list').documentType, 'unrelated text → unknown, no guess');
  // v2.7.0 honest-uncertainty fix: structure without identifying evidence is
  // UNKNOWN with a clear note — never "looks like another document type".
  const structureOnly = classifyDocument('SYNTHETIC\nName: X\nDate of Birth: 1990-01-01');
  add('DOC-CLS-04', 'classification', 'UNKNOWN', structureOnly.documentType, 'generic labeled document → uncertain (never "another document type")');
  add('DOC-CLS-04b', 'classification', true, typeof structureOnly.uncertainty === 'string' && structureOnly.uncertainty.length > 20, 'text without identifying evidence gets a clear uncertainty note');
  add('DOC-CLS-04c', 'classification', true, classifyDocument('SYNTHETIC\nName: X\nDate of Birth: 1990-01-01', { uploadSlot: 'nid' }).mismatchWarning === null, 'uncertain text never raises the mismatch warning');
  add('DOC-CLS-05', 'classification', true, /looks like PASSPORT/.test(classifyDocument(passportText, { uploadSlot: 'nid' }).mismatchWarning || ''), 'upload-slot mismatch reported (passport in NID slot)');
  add('DOC-CLS-06', 'classification', true, classifyDocument(nidText, { uploadSlot: 'nid' }).mismatchWarning === null, 'matching slot has no warning');
  add('DOC-CLS-07', 'classification', true, !JSON.stringify(classifyDocument(passportText)).match(/authentic|counterfeit|fraud/i), 'classification never claims authenticity or fraud detection');
  // v2.7.0: the shipped sample images classify as their true type — the
  // exact regression the independent review demanded (v2.6.2 warned
  // "resembles another document type" on this very image).
  add('DOC-CLS-08', 'classification', 'NID', classifyDocument(shippedNidOcrText, { uploadSlot: 'nid' }).documentType, 'shipped NID sample (real OCR text) → NID, no false warning');
  add('DOC-CLS-08b', 'classification', true, classifyDocument(shippedNidOcrText, { uploadSlot: 'nid' }).mismatchWarning === null, 'shipped NID sample raises no type warning');
  add('DOC-CLS-09', 'classification', 'PASSPORT', classifyDocument(shippedPassportOcrText, { uploadSlot: 'passport' }).documentType, 'shipped passport sample (real OCR text) → PASSPORT');
  add('DOC-CLS-10', 'classification', 'NID', classifyDocument('SYNTHETIC\nName: X\nDate of Birth: 1990-01-01\nDocument Type: NID').documentType, 'self-declared type line is identifying evidence');
  const conflicting = classifyDocument(nidText + '\nDocument Type: Passport\nPASSPORT', {});
  add('DOC-CLS-11', 'classification', 'UNKNOWN', conflicting.documentType, 'genuinely conflicting NID+passport evidence → unknown, never a guess');
  add('DOC-CLS-11b', 'classification', true, (conflicting.uncertainty || '').includes('both NID and passport'), 'conflicting evidence carries an explicit conflict note');
  const weak = classifyDocument('SYNTHETIC\nName: X\nDate of Birth: 1990-01-01\nNID', {});
  add('DOC-CLS-12', 'classification', 'UNKNOWN', weak.documentType, 'weak single-signal evidence → uncertain, below the reporting bar');

  // ── Structured extraction ──────────────────────────────────────────────
  const bnText = 'SYNTHETIC\nনামঃ আমিনা রহমান\nজন্ম তারিখ: ১৯৯৮-০৪-১২\nNID: 1998745612345';
  const bn = extractStructuredFields(bnText, { documentType: 'NID', extractionMethod: 'IMAGE_OCR', page: 1 });
  add('DOC-EXT-01', 'structured extraction', 'আমিনা রহমান', bn.fields.name.value, 'Bengali name label (নামঃ) parsed');
  add('DOC-EXT-02', 'structured extraction', '1998-04-12', bn.fields.dob.value, 'Bengali numerals normalized to ASCII');
  add('DOC-EXT-03', 'structured extraction', '1998745612345', bn.fields.documentNumber.value, 'NID number label parsed');
  add('DOC-EXT-04', 'structured extraction', true, StructuredExtractionSchema.safeParse(bn).success, 'output conforms to the Zod schema');
  const words = [
    { text: 'Name:', confidence: 97 }, { text: 'Amina', confidence: 91 }, { text: 'Rahman', confidence: 88 }, { text: 'noise', confidence: 10 },
  ];
  const en = extractStructuredFields('SYNTHETIC\nName: Amina Rahman\nDate of Birth: 1998-04-12\nPassport No: BP1234567', { documentType: 'PASSPORT', extractionMethod: 'PDF_TEXT', words });
  add('DOC-EXT-05', 'structured extraction', true, Math.abs(en.fields.name.confidence - 89.5) < 0.01, 'word-level confidence associated (mean of matched words, null if unavailable)');
  add('DOC-EXT-06', 'structured extraction', true, en.fields.dob.confidence === null, 'no matching words → confidence null (never fabricated)');
  const dup = extractStructuredFields('Name: Amina\nName: Amina Rahman\nDate of Birth: 1998-04-12');
  add('DOC-EXT-07', 'structured extraction', true, dup.fields.name.value === 'Amina' && dup.fields.name.candidates.length === 2 && dup.warnings.some((w) => w.includes('Duplicate')), 'duplicate candidates kept visible, first used, warning recorded');
  const missing = extractStructuredFields('SYNTHETIC\nনাম: আমিনা রহমান');
  add('DOC-EXT-08', 'structured extraction', true, missing.fields.dob.value === null && missing.warnings.some((w) => w.includes('never invented')), 'missing values stay null — never invented');
  add('DOC-EXT-09', 'structured extraction', true, extractStructuredFields('নাম (বাংলা): আমিনা\nনাম (ইংরেজি): Amina').fields.nameBn.value === 'আমিনা', 'explicit bilingual name labels parsed separately');

  // ── Comparison states ──────────────────────────────────────────────────
  const F = (value, confirmed = true, candidates = []) => ({ value, confirmed, candidates });
  add('DOC-CMP-01', 'cross-document comparison', 'CONSISTENT', compareField(F('Amina Rahman'), F('AMINA   RAHMAN'), { type: 'name' }).state, 'formatting-only differences are consistent');
  add('DOC-CMP-02', 'cross-document comparison', 'DISCREPANCY', compareField(F('Amina Rahman'), F('Amina Rahaman'), { type: 'name' }).state, 'spelling difference stays visible — never auto-merged');
  add('DOC-CMP-03', 'cross-document comparison', 'MISSING', compareField(F(null), F('1998-04-12'), { type: 'dob' }).state, 'absent value → MISSING');
  add('DOC-CMP-04', 'cross-document comparison', 'UNCONFIRMED', compareField(F('Amina', false), F('Amina'), { type: 'name' }).state, 'unconfirmed fields cannot authoritatively compare');
  add('DOC-CMP-05', 'cross-document comparison', 'AMBIGUOUS', compareField(F('Amina', true, ['Amina', 'Amina Rahman']), F('Amina'), { type: 'name' }).state, 'duplicate candidates force human selection');
  add('DOC-CMP-06', 'cross-document comparison', 'INVALID_FORMAT', compareField(F('1998-13-45'), F('1998-04-12'), { type: 'dob' }).state, 'impossible date rejected by format validation');
  const docs = compareDocuments(
    { fields: { name: F('Amina Rahman'), dob: F('1998-04-12'), documentNumber: F('1998745612345') }, confirmed: true },
    { fields: { name: F('Amina Rahaman'), dob: F('1998-04-12'), documentNumber: F('BP1234567') }, confirmed: true }
  );
  add('DOC-CMP-07', 'cross-document comparison', 'DISCREPANCY', docs.summary, 'document summary reflects the worst corresponding-field outcome');
  add('DOC-CMP-08', 'cross-document comparison', true, docs.documentNumbersCompared === false, 'NID and passport numbers are never compared as identity');
  const minimal = comparisonForAssistant(docs);
  add('DOC-CMP-09', 'cross-document comparison', true,
    !JSON.stringify(minimal).includes('Amina') && !JSON.stringify(minimal).includes('1998'),
    'assistant payload carries only minimal findings — no identity values');
  add('DOC-CMP-10', 'cross-document comparison', true, COMPARISON_STATES.length === 6, 'six explicit result states defined');

  // ── Masking ────────────────────────────────────────────────────────────
  add('DOC-MSK-01', 'masking', '••••••••••345', maskNid('1998745612345'), 'NID masked to last 3 digits');
  add('DOC-MSK-02', 'masking', '••••••567', maskPassport('BP1234567'), 'passport masked');
  add('DOC-MSK-03', 'masking', true, maskPhone('+8801712345678').endsWith('678') && !maskPhone('+8801712345678').includes('01712'), 'phone masked to last 3');
  add('DOC-MSK-04', 'masking', true, /^DE••••12$/.test(maskReference('DEMO-REF-0012')), 'reference partially masked');

  // ── Lifecycle provenance ───────────────────────────────────────────────
  add('DOC-LIFE-01', 'extraction provenance', true, Object.keys(EXTRACTION_METHODS).length === 6, 'six provenance methods defined (imported text added v2.7.0)');
  add('DOC-LIFE-02', 'extraction provenance', 'Scanned PDF OCR', methodLabel('SCANNED_PDF_OCR'), 'method labels are explicit and distinct');
  add('DOC-LIFE-03', 'extraction provenance', true, methodLabel('PDF_TEXT') !== methodLabel('IMAGE_OCR'), 'direct PDF text is never labeled as live image OCR');
  // v2.7.0 review fix: an imported TXT file is a FILE READ, not hand typing —
  // its label must say so, and "Manual entry" is reserved for user-entered
  // values (the shipped synthetic-nid.txt used to be mislabeled).
  add('DOC-LIFE-04', 'extraction provenance', 'Imported text file', methodLabel('IMPORTED_TEXT'), 'imported TXT files get their own honest provenance label');
  add('DOC-LIFE-05', 'extraction provenance', true, methodLabel('IMPORTED_TEXT') !== methodLabel('MANUAL_ENTRY'), 'imported text is never labeled as manual entry');
  add('DOC-LIFE-06', 'extraction provenance', 'ইমপোর্ট করা টেক্সট ফাইল', methodLabel('IMPORTED_TEXT', true), 'Bengali label for imported text files');
  add('DOC-LIFE-07', 'extraction provenance', true, methodLabel('IMPORTED_TEXT') !== methodLabel('IMAGE_OCR') && methodLabel('IMPORTED_TEXT') !== methodLabel('PDF_TEXT'), 'imported text never masquerades as OCR or PDF extraction');
  // The shipped sample text (what synthetic-nid.txt actually contains) must
  // extract fields AND classify as NID through the real extraction path.
  const importedShipped = extractStructuredFields(shippedNidOcrText, { extractionMethod: 'IMPORTED_TEXT' });
  add('DOC-LIFE-08', 'extraction provenance', 'Amina Rahman', importedShipped.fields.name.value, 'shipped NID TXT extracts the fictional name via IMPORTED_TEXT');
  add('DOC-LIFE-09', 'extraction provenance', 'IMPORTED_TEXT', importedShipped.extractionMethod, 'the extraction schema accepts and records IMPORTED_TEXT');

  // ── Quality heuristics ─────────────────────────────────────────────────
  const sharp = Array.from({ length: 100 }, (_, i) => (i % 10 < 5 ? 20 : 230));
  const flat = new Array(100).fill(128);
  add('DOC-QA-01', 'quality heuristics', true, assessImageQuality({ width: 800, height: 600, luminance: sharp }).readable, 'sharp high-contrast document readable');
  add('DOC-QA-02', 'quality heuristics', true, assessImageQuality({ width: 800, height: 600, luminance: flat }).issues.some((i) => i.includes('contrast')), 'flat image flagged low contrast');
  add('DOC-QA-03', 'quality heuristics', true, assessImageQuality({ width: 120, height: 90 }).issues.some((i) => i.includes('resolution')), 'tiny image flagged low resolution');
  const grid = luminanceGrid({ data: new Uint8ClampedArray([10, 10, 10, 255, 240, 240, 240, 255]), width: 2, height: 1 }, 1);
  add('DOC-QA-04', 'quality heuristics', true, grid.length === 2 && grid[0] === 10 && grid[1] === 240, 'luminance grid computed from image data');
}
