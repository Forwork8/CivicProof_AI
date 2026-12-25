// Public reference snapshot: official-domain indexed excerpt checked 2026-12-25.
// Direct page was not readable in review environment. Not a live API, legal ruling,
// or specialist-reviewed eligibility mapping. Domestic fees include 15% VAT.
export const FEE_REFERENCE = Object.freeze({
  url:'https://www.epassport.gov.bd/instructions/passport-fees',
  publishedUpdate:'2026-07-12', checkedAt:'2026-12-25',
  rows:Object.freeze([
    Object.freeze({pages:48,years:5,regular:4025,express:6325,superExpress:8625}),
    Object.freeze({pages:48,years:10,regular:5750,express:8050,superExpress:10350}),
    Object.freeze({pages:64,years:5,regular:6325,express:8625,superExpress:12075}),
    Object.freeze({pages:64,years:10,regular:8050,express:10350,superExpress:13800}),
  ])
});
export const OFFICIAL_SERVICE_LINKS = Object.freeze([
  {title:'Official fee and payment options',bn:'সরকারি ফি ও পেমেন্ট',url:FEE_REFERENCE.url},
  {title:'Official application status',bn:'আবেদনের সরকারি অবস্থা',url:'https://epassport.gov.bd/authorization/application-status'},
  {title:'Government Grievance Redress System',bn:'সরকারি অভিযোগ প্রতিকার ব্যবস্থা',url:'https://grs.gov.bd/'},
]);
export function answerFeeReference(query,language='en'){
  if(typeof query!=='string'||query.length>2000)return null;
  const q=query.normalize('NFKC').trim().toLowerCase();
  const unofficial=/(?:unofficial fee|অনানুষ্ঠানিক ফি)/i.test(q);
  const simple=/^(?:(?:what (?:is|are) (?:the )?|how much (?:is|are) (?:the )?)?(?:official |government |published |bangladesh |e-?passport |passport |reissue |re-issue )*(?:fee|fees)(?: (?:for|in) (?:a |an |the )?(?:bangladesh|passport|reissue|re-issue))?\s*[?!.]*|(?:বাংলাদেশে |ই-পাসপোর্ট |পাসপোর্ট |পাসপোর্ট অফিসে |রি-ইস্যু |সরকারি |নির্ধারিত |সরকারি নির্ধারিত )*(?:ফি|খরচ) কত\s*[?।!]*|passport fee koto\s*[?!.]*)$/iu.test(q);
  if(!simple&&!unofficial)return null;
  const bn=language!=='en';
  const rows=FEE_REFERENCE.rows.map(r=>bn
    ? `${r.pages} পৃষ্ঠা / ${r.years} বছর: নিয়মিত ৳${r.regular.toLocaleString('bn-BD')}, এক্সপ্রেস ৳${r.express.toLocaleString('bn-BD')}, সুপার এক্সপ্রেস ৳${r.superExpress.toLocaleString('bn-BD')}`
    : `${r.pages} pages / ${r.years} years: regular BDT ${r.regular.toLocaleString('en-US')}, express BDT ${r.express.toLocaleString('en-US')}, super express BDT ${r.superExpress.toLocaleString('en-US')}`);
  const intro=unofficial?(bn?'সংগৃহীত উৎসে অতিরিক্ত অনানুষ্ঠানিক ফি বাধ্যতামূলক হওয়ার সমর্থন নেই। এটি কোনো ব্যক্তির বিরুদ্ধে অভিযোগ বা আইনগত সিদ্ধান্ত নয়। সরকারি নির্দেশনা ও রশিদ চাইতে পারেন।':'This collection does not establish that an additional unofficial fee is mandatory. This is not a finding against a person or a legal decision. Request the published instruction and official receipt.'):
    (bn?'প্রকাশিত বাংলাদেশ-অভ্যন্তরীণ ফি (১৫% VAT সহ)। আপনার জন্য কোনটি প্রযোজ্য তা নির্ধারণ করা হয়নি।':'Published domestic fees (including 15% VAT). This does not determine which option applies to you.');
  const limit=bn?'সরকারি উৎসের সার্চ-ইনডেক্স তথ্য ২৫ ডিসেম্বর ২০২৬ যাচাই করা হয়েছে; পৃষ্ঠার আপডেট ১২ জুলাই ২০২৬। বিদেশি মিশন ও বিশেষ শ্রেণি অন্তর্ভুক্ত নয়। পরিশোধের আগে সরকারি পোর্টালে মিলিয়ে নিন।':'Official-domain indexed reference checked 25 Dec 2026; page update 12 Jul 2026. Overseas missions and special categories are not covered. Verify on the official portal before paying.';
  return {mode:unofficial?'gated':'offline',gate:'published-fee-reference',findingStatus:unofficial?'ABSTAIN':'NEEDS_REVIEW',
    engineStatus:'Published reference only; no eligibility decision',answer:[intro,...rows,limit].join('\n\n'),
    confidence:'low',language,claims:[],evidence:[],clarificationQuestions:[],sourceLinks:OFFICIAL_SERVICE_LINKS,
    note:'Structured public reference; no model call or specialist review. Indexed source, not a live fee API.'};
}
