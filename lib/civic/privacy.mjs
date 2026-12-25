/**
 * Privacy protection before any external inference.
 *
 * Citizen questions may contain personal data (names after a label, NID or
 * passport numbers, dates of birth, phone numbers, emails). Everything that
 * leaves the local pipeline toward an external model provider passes through
 * redactForInference() first. The redacted text is what is ever sent; the
 * redaction list reports only TYPES and counts — the original values never
 * leave this function's caller and are never logged.
 */

/**
 * @param {string} text raw citizen text
 * @returns {{redacted:string, counts:Record<string,number>, total:number}}
 */
export function redactForInference(text) {
  const counts = {};
  let total = 0;
  const bump = (type) => { counts[type] = (counts[type] || 0) + 1; total++; };
  let redacted = String(text ?? '');
  const sub = (re, type) => {
    redacted = redacted.replace(re, () => { bump(type); return '[' + type + ']'; });
  };
  // Names introduced by a label (structured or typed like "name: Amina Rahman",
  // "name in english: …", "naam: …"). Longer label forms must precede "name".
  sub(/(?:^|[\s\n])(?:full name|name in (?:english|bangla|bengali)|name|nam|naam|নাম)\s*[:：=]\s*[A-Za-z\u0980-\u09FF][A-Za-z\u0980-\u09FF .'-]{1,60}/gi, 'NAME');
  // Challenge-200 finding (Prompt 06): labeled addresses previously survived
  // the JS layer (the historic 0-leak address result came from the LOCAL
  // Presidio service, which is not the production boundary). Recognize
  // labeled addresses here so the production boundary covers the common
  // assistant input form.
  sub(/(?:^|[\s\n])(?:(?:address|ঠিকানা|গ্রাম)\s*[:：=]\s*|(?:বাড়ি|house|road|রোড)\s*[:#]?\s*\d)[^\n।.?!;\r\n]{2,100}/gi, 'ADDRESS');
  // Emails and URLs first (they can contain digit runs).
  sub(/[\w.+-]+@[\w-]+\.[\w.]+/g, 'EMAIL');
  sub(/https?:\/\/\S+/g, 'URL');
  // Dates of birth (and any explicit date) in YYYY-M-D form — ASCII digits.
  sub(/\b(?:19|20)\d{2}[-/.]\d{1,2}[-/.]\d{1,2}\b/g, 'DATE');
  // Challenge-200 finding (Prompt 06): Bengali-digit dates such as
  // ১৯৯৮-০৪-১২ previously survived every outbound layer. Recognize the
  // Bengali-digit YYYY-M-D form here as well.
  sub(/[১২][০-৯][০-৯][০-৯][-\/\.][০-৯]{1,2}[-\/\.][০-৯]{1,2}/g, 'DATE');
  // Bangladeshi phone numbers — before the generic digit-run rule.
  sub(/\+?8?8?01[3-9]\d{8}\b/g, 'PHONE');
  // Application references (DEMO-0001, civic-2026-88, REF-9988776…). The
  // suffix must contain at least one digit so ordinary hyphenated words
  // ("app-store", "demo-only") are not touched.
  sub(/(?:DEMO|CIVIC|REF|APP)[-_]?(?=[0-9a-zA-Z-]*\d)[0-9a-zA-Z-]{2,12}/gi, 'REF');
  // Passport-style identifiers (e.g., AB1234567) and long digit runs
  // (NID/BRC numbers), ASCII or Bengali digits. The spaced/hyphenated
  // uppercase form ("EP 4455667") is case-sensitive on purpose: lowercase
  // two-letter words before digit runs ("or 12345678") must not be caught,
  // while genuine uppercase passport prefixes are.
  sub(/(?<![A-Za-z0-9০-৯])[A-Z]{1,2}[0-9০-৯]{6,8}(?![A-Za-z0-9০-৯])/gi, 'ID');
  sub(/(?<![A-Za-z0-9০-৯])[A-Z]{1,2}[ -][0-9০-৯]{6,8}(?![A-Za-z0-9০-৯])/g, 'ID');
  // Grouped long identifiers — NID-style digit groups joined by single
  // hyphens or spaces ("1998-7456-12345", "1998 7456 12345"). Group shape
  // 4-4-(4|5) cannot collide with dates (4-1-2 / 2-2-4) or phone numbers.
  sub(/(?<![0-9০-৯])[0-9০-৯]{4}[-\s][0-9০-৯]{4}[-\s][0-9০-৯]{4,5}(?![0-9০-৯])/g, 'ID');
  sub(/[0-9০-৯]{8,}/g, 'ID');
  sub(/(?<![0-9০-৯])[0-9০-৯]{1,2}[-/.][0-9০-৯]{1,2}[-/.][12১২][0-9০-৯]{3}(?![0-9০-৯])/g, 'DATE');
  return { redacted, counts, total };
}
