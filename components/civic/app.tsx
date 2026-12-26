'use client';
import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  ShieldCheck,
  LayoutDashboard,
  Files,
  FileSearch,
  ListChecks,
  MessageSquareText,
  GitBranch,
  BookOpen,
  Settings,
  ArrowUpRight,
  ArrowRight,
  Check,
  Plus,
  ChevronRight,
  Globe,
  LockKeyhole,
  Info,
  Download,
  Upload,
  Search,
  CheckCircle2,
  AlertTriangle,
  Trash2,
  Copy,
  Menu,
  X,
  FileText,
  ScanLine,
  CheckCheck,
  LifeBuoy,
  ChevronDown,
  Database,
  Command,
  Eye,
  Shield,
  ClipboardCheck,
  Mail,
  Layers,
  Sparkles,
} from 'lucide-react';
import {
  sources,
  rules,
  defaultContext,
  GUIDED_DEMO_CONTEXT,
  ORDINARY_USER_CONTEXT,
  sampleTexts,
  extractFields,
  compareFields,
  evaluateRequirements,
  makeLetter,
  normalize,
  registryStats,
  VERSION,
} from '@/lib/civic/engine.mjs';
import { releaseLabel, sourceTreeUrl, REPOSITORY_URL, CANONICAL_URL } from '@/lib/civic/release.mjs';
import { capabilityMatrix } from '@/lib/civic/capabilities/registry.mjs';
import { patchWorkspaceSnapshot, takeWorkspaceSnapshot, clearWorkspaceSnapshot } from '@/lib/civic/workspace-relay';
import { validateFileInput } from '@/lib/civic/documents/validation.mjs';
import { classifyDocument } from '@/lib/civic/documents/classify.mjs';
import { extractStructuredFields } from '@/lib/civic/documents/fields.mjs';
/** Typed view over the untyped .mjs structured-extraction result. */
type StructuredFields = {
  documentType: DocMeta['documentType'];
  extractionMethod: DocMeta['method'];
  fields: {
    name: { value: string | null; confidence: number | null; candidates: string[] };
    dob: { value: string | null; confidence: number | null; candidates: string[] };
    documentNumber: { value: string | null; confidence: number | null; candidates: string[] };
    nameBn: { value: string | null };
    nameEn: { value: string | null };
  };
  warnings: string[];
};
const extractTyped = (text: string, opts: Parameters<typeof extractStructuredFields>[1]): StructuredFields =>
  extractStructuredFields(text, opts) as unknown as StructuredFields;
import { methodLabel } from '@/lib/civic/documents/lifecycle.mjs';
import { assessImageQuality, luminanceGrid } from '@/lib/civic/documents/quality.mjs';
import { maskNid, maskPassport } from '@/lib/civic/documents/mask.mjs';
import { recognizeImage, terminateOcr } from '@/lib/civic/documents/ocr.mjs';
import { compareDocuments } from '@/lib/civic/documents/compare.mjs';
import ReviewRequest from '@/components/civic/review-request';
import VoiceInput from '@/components/civic/voice-input';
import { JudgeStrip, EvaluationPortal, ArchitecturePortal, SecurityPortal } from '@/components/civic/judge-portal';

type Context = Partial<typeof defaultContext>;
type Fields = { name: string; dob: string; type?: string; synthetic?: boolean };
/** Per-document provenance metadata (transient; masked values only in persistence). */
type DocMeta = {
  method: 'IMAGE_OCR' | 'SCANNED_PDF_OCR' | 'PDF_TEXT' | 'IMPORTED_TEXT' | 'MANUAL_ENTRY' | 'PRELOADED_SAMPLE';
  documentType: 'NID' | 'PASSPORT' | 'OTHER' | 'UNKNOWN';
  slotMismatch: string | null;
  typeUncertainty: string | null;
  fieldConfidence: { name: number | null; dob: number | null; documentNumber: number | null };
  maskedNumber: string;
  warnings: string[];
  qualityIssues: string[];
  pages: number;
};
type Event = { id: string; type: string; description: string; at: string; attachment?: string; label: string };
type RawTexts = { nid: string; passport: string };
type State = {
  rawTexts: RawTexts;
  context: Context;
  documents: Record<string, boolean>;
  fields: { nid: Fields; passport: Fields };
  confirmed: boolean;
  events: Event[];
  request: string;
  letter: string;
  sourceIds: string[];
};
type Finding = {
  field: string;
  original: string[];
  normalized: (string | null)[];
  status: string;
  source: string;
  rule: string;
  message: string;
};
type DemandMatch = {
  id: string;
  title: string;
  bn: string;
  passage: string;
  source: string;
  clause: string;
  review: string;
  score?: number;
};
type DemandResult = {
  status: string;
  matches: DemandMatch[];
  method: string;
  query: string;
  limitation: string;
  nextAction: string;
  error?: string;
};
type EvalReport = {
  runDate: string;
  total: number;
  passed: number;
  failed: number;
  metrics: { mismatchPrecision: number; mismatchRecall: number; abstentionRate: number };
};
type AssistantClaim = {
  text: string;
  evidenceIds: string[];
  verdict: string;
  validation?: string;
};
type AssistantEvidence = {
  evidenceId: string;
  sourceId: string;
  ruleIds: string[];
  clause: string;
  passage: string;
  contentHash: string;
};
type SubFinding = {
  intent: string;
  engineStatus: string;
  findingStatus: 'SUPPORTED' | 'NEEDS_REVIEW' | 'ABSTAIN';
  evidenceIds: string[];
  excerpt?: { evidenceId: string; passage: string } | null;
  note?: string;
};
type AssistantResult = {
  mode: 'live' | 'offline' | 'gated' | 'compound';
  gate?: string;
  findingStatus?: 'SUPPORTED' | 'NEEDS_REVIEW' | 'ABSTAIN';
  answer: string;
  claims: AssistantClaim[];
  subFindings?: SubFinding[];
  rejectedClaims?: { reason: string; detail?: string; evidenceIds?: string[] }[];
  evidence: AssistantEvidence[];
  clarificationQuestions: string[];
  sourceLinks?: { title: string; bn: string; url: string }[];
  language: string;
  confidence: string;
  engineStatus?: string;
  provider?: string;
  chatModel?: string;
  redactionCounts?: Record<string, number>;
  validation?: { supported: number; conditional?: number; invalid: number; invalidCitations: string[] };
  note?: string;
  error?: string;
};
type IconComponent = React.ComponentType<{ size?: number }>;
type NavEntry = readonly [string, string, string, IconComponent];

const blank: Fields = { name: '', dob: '' };

/* ── Module-level operation generations (v2.6.1) ─────────────────────────────
   The generation counters for assistant requests, demand checks and OCR live
   at MODULE scope, shared by EVERY mounted instance of the workspace. The old
   per-instance refs could collide after a route change (a remounted instance
   restarts at zero), letting an UNMOUNTED instance's late callback pass its
   own stale check and write into the module-level relay. Module-scope counters
   make that impossible: bumping a generation (or aborting its controller)
   invalidates every pending operation of that kind — question edits, new
   questions, document uploads, route changes/unmounts, session clears and any
   future account switch all funnel through these three helpers. */
let assistantGeneration = 0;
let ocrGeneration = 0;
let demandGeneration = 0;
let assistantAbortController: AbortController | null = null;
let demandAbortController: AbortController | null = null;
/*
 * BUSY-OWNERSHIP (v2.6.2 fix of a real v2.6.1 defect): an invalidated run
 * (question edited, request edited, session cleared while pending) is
 * aborted and must STILL release the busy flag it holds — otherwise the
 * Ask/Check/Upload buttons stay permanently disabled on the mounted
 * instance. A newer run takes ownership first, so a superseded run's
 * finally skips the reset (the new run owns the flag). Route-change
 * unmounts make the stale setBusy a harmless no-op (React 18).
 */
let assistantBusyOwner: number | null = null;
let demandBusyOwner: number | null = null;
let ocrBusyOwner: number | null = null;
/* Ownership transitions happen ONLY through these module-level helpers (the
 * react-compiler lint forbids assigning module vars directly inside
 * components — the same reason invalidate* are module-level functions). */
function claimAssistantBusy(generation: number) { assistantBusyOwner = generation; }
function releaseAssistantBusy(generation: number): boolean {
  if (assistantBusyOwner === generation) { assistantBusyOwner = null; return true; }
  return false;
}
function claimDemandBusy(generation: number) { demandBusyOwner = generation; }
function releaseDemandBusy(generation: number): boolean {
  if (demandBusyOwner === generation) { demandBusyOwner = null; return true; }
  return false;
}
function claimOcrBusy(generation: number) { ocrBusyOwner = generation; }
function releaseOcrBusy(generation: number): boolean {
  if (ocrBusyOwner === generation) { ocrBusyOwner = null; return true; }
  return false;
}
function invalidateAssistant() {
  assistantGeneration += 1;
  assistantAbortController?.abort();
  assistantAbortController = null;
}
function invalidateDemand() {
  demandGeneration += 1;
  demandAbortController?.abort();
  demandAbortController = null;
}
function invalidateOcr() {
  ocrGeneration += 1;
}
/** Invalidate every pending operation (unmount, session clear, account switch). */
function invalidateWorkspaceOperations() {
  invalidateAssistant();
  invalidateDemand();
  invalidateOcr();
}

/**
 * Relayed state: React state whose setter ALSO writes through SYNCHRONOUSLY
 * to the module-level workspace relay at CALL time. The Next.js App Router
 * discards the page component on every pathname change and the unmounting
 * instance's pending updates die with it, so deferring the relay write to
 * render time would lose the very update that precedes a navigation
 * (exactly how the guided demo used to vanish). The value-form setValue plus
 * the ref mirror keep the public Dispatch<SetStateAction> shape while every
 * write is computed and relayed eagerly, correctly chained even when several
 * updates are queued in one tick.
 */
function useRelayedState<S>(
  relay: ReturnType<typeof takeWorkspaceSnapshot>,
  key: 'state' | 'textOrigin' | 'docMeta' | 'demandResult' | 'assistantQ' | 'assistantResult' | 'demoStep' | 'letterName' | 'letterRef' | 'letterLang' | 'toast',
  initial: S
): [S, (v: S | ((prev: S) => S)) => void] {
  const relayInit = (relay?.[key] as S | undefined) ?? initial;
  const [value, setValue] = useState<S>(relayInit);
  const ref = useRef<S>(relayInit);
  const set = (v: S | ((prev: S) => S)) => {
    const next = typeof v === 'function' ? (v as (prev: S) => S)(ref.current) : v;
    ref.current = next;
    patchWorkspaceSnapshot(key, next);
    setValue(next);
  };
  return [value, set];
}

const initial: State = {
  rawTexts: { nid: '', passport: '' },
  context: { ...ORDINARY_USER_CONTEXT },
  documents: {},
  fields: { nid: { ...blank }, passport: { ...blank } },
  confirmed: false,
  events: [],
  request: '',
  letter: '',
  sourceIds: [],
};
const nav: readonly NavEntry[] = [
  ['/dashboard', 'Overview', 'ওভারভিউ', LayoutDashboard],
  ['/document-check', 'Document preflight', 'কাগজপত্র যাচাই', ScanLine],
  ['/requirements', 'Requirements', 'প্রয়োজনীয় কাগজপত্র', ListChecks],
  ['/requirement-checker', 'Request checker', 'অতিরিক্ত চাহিদা যাচাই', FileSearch],
  ['/assistant', 'Ask CivicProof AI', 'AI সহকারী', Sparkles],
  ['/journey', 'Evidence timeline', 'ঘটনার প্রমাণপঞ্জি', GitBranch],
  ['/clarification', 'Clarification letter', 'ব্যাখ্যার আবেদন', MessageSquareText],
] as const;
const secondary: readonly NavEntry[] = [
  ['/sources', 'Source registry', 'উৎসের তালিকা', Database],
  ['/docs', 'Technical docs', 'প্রযুক্তিগত তথ্য', BookOpen],
  ['/settings', 'Settings & privacy', 'সেটিংস ও গোপনীয়তা', Settings],
] as const;
const judgeNav: readonly NavEntry[] = [
  ['/evaluation', 'Judge evaluation', 'জজ মূল্যায়ন', ClipboardCheck],
  ['/architecture', 'System architecture', 'সিস্টেম আর্কিটেকচার', Layers],
  ['/security', 'Security & responsible AI', 'নিরাপত্তা ও দায়িত্বশীল AI', Shield],
] as const;

/**
 * Stable event-type identifiers. Identifiers are stored verbatim in saved
 * events and JSON exports; only the DISPLAYED names follow the language
 * switch (v2.7.0 review fix: the Bengali form no longer shows English
 * category values). The Add-an-event form offers the citizen categories;
 * 'Document preflight' is a programmatic label with its own translation.
 */
const EVENT_CATEGORIES = [
  'Application submission',
  'Receipt',
  'Additional-document request',
  'Resubmission',
  'Follow-up',
  'Delay',
  'Clarification request',
] as const;
const EVENT_LABELS: Record<string, string> = {
  'Application submission': 'আবেদন জমা',
  Receipt: 'রশিদ',
  'Additional-document request': 'অতিরিক্ত কাগজপত্রের চাহিদা',
  Resubmission: 'পুনঃজমা',
  'Follow-up': 'ফলো-আপ',
  Delay: 'বিলম্ব',
  'Clarification request': 'ব্যাখ্যার অনুরোধ',
  'Document preflight': 'কাগজপত্র যাচাই',
};

/**
 * Guided demonstration: a complete, clearly synthetic scenario (NID "Amina
 * Rahman" vs passport "Amina Rahaman", DOB 1998-04-12, information changing)
 * walked through in seven labelled steps. Steps describe the flow; nothing is
 * ever auto-confirmed or auto-completed for the judge.
 */
const DEMO_STEPS = [
  {
    step: 1,
    route: '/document-check',
    title: 'Document intelligence',
    titleBn: 'ডকুমেন্ট ইন্টেলিজেন্স',
    hint: 'Two synthetic documents are preloaded as typed samples — not live OCR. Inspect the extracted text panel below each field, or run live OCR on the watermarked sample image.',
    hintBn: 'দুটি কাল্পনিক কাগজ টাইপ করা নমুনা হিসেবে লোড হয়েছে — লাইভ OCR নয়। প্রতিটি তথ্যের নিচে পড়া লেখাটি দেখুন, অথবা ওয়াটারমার্কযুক্ত নমুনায় লাইভ OCR চালান।',
  },
  {
    step: 2,
    route: '/document-check',
    title: 'Extracted field confirmation',
    titleBn: 'তথ্য নিশ্চিতকরণ',
    hint: 'Review both extracted fields, then press Confirm & compare. Nothing is ever confirmed automatically — the human is the final check.',
    hintBn: 'দুটি তথ্য যাচাই করে নিশ্চিত করুন। কিছুই স্বয়ংক্রিয়ভাবে নিশ্চিত হয় না — চূড়ান্ত যাচাই মানুষের।',
  },
  {
    step: 3,
    route: '/document-check',
    title: 'Discrepancy detection',
    titleBn: 'অসঙ্গতি শনাক্তকরণ',
    hint: 'The names differ by one letter: Amina Rahman vs Amina Rahaman. Open “Inspect evidence” to compare original and normalized values. The date of birth is consistent.',
    hintBn: 'নামে এক অক্ষরের পার্থক্য: Amina Rahman বনাম Amina Rahaman। “প্রমাণের বিস্তারিত” খুলে মূল ও স্বাভাবিকীকৃত মান দেখুন। জন্মতারিখ সঙ্গতিপূর্ণ।',
  },
  {
    step: 4,
    route: '/requirements',
    title: 'Conditional checklist',
    titleBn: 'শর্তসাপেক্ষ তালিকা',
    hint: '“Information is changing” is enabled for this scenario, so the correction rules (R14/R15) apply. Mark readiness yourself — statuses stay citizen-reported, never authenticated.',
    hintBn: 'এই দৃশ্যে “তথ্য পরিবর্তন” চালু, তাই সংশোধনের নিয়ম (R14/R15) প্রযোজ্য। প্রস্তুতি নিজে চিহ্নিত করুন — সবই নাগরিকের বর্ণনা, প্রমাণিত নয়।',
  },
  {
    step: 5,
    route: '/sources',
    title: 'Official evidence inspection',
    titleBn: 'সরকারি উৎস পরীক্ষা',
    hint: 'Open SRC-01 and read the original clause passages behind the checklist. Note each source’s publication date and review status — some are only search-index passages.',
    hintBn: 'SRC-01 খুলে তালিকার পেছনের মূল বক্তব্যগুলো পড়ুন। প্রতিটি উৎসের প্রকাশকাল ও পর্যালোচনার অবস্থা লক্ষ করুন — কিছু উৎস কেবল সার্চ-ইনডেক্স বক্তব্য।',
  },
  {
    step: 6,
    route: '/requirement-checker',
    title: 'Unsupported-request handling',
    titleBn: 'অসমর্থিত চাহিদা মোকাবিলা',
    hint: 'The demo preloads “A bank statement”. Run Check available guidance: no passage supports it, so the engine abstains — a collection limitation, not proof the request is invalid.',
    hintBn: 'ডেমোতে “ব্যাংক স্ট্যাটমেন্ট” লোড করা আছে। “প্রকাশিত তথ্য যাচাই করুন” চাপুন: কোনো তথ্য নেই, তাই ইঞ্জিন বিরত থাকে — এটি সংগ্রহের সীমাবদ্ধতা, চাহিদা অবৈধ হওয়ার প্রমাণ নয়।',
  },
  {
    step: 7,
    route: '/clarification',
    title: 'Clarification letter',
    titleBn: 'ব্যাখ্যার চিঠি',
    hint: 'Create the editable bilingual draft that respectfully asks which published instruction applies to the request. Nothing is sent anywhere.',
    hintBn: 'সম্পাদনাযোগ্য দুই-ভাষার খসড়া তৈরি করুন, যা বিনয়ের সঙ্গে জিজ্ঞাসা করে কোন প্রকাশিত নির্দেশনা প্রযোজ্য। কোথাও কিছু পাঠানো হয় না।',
  },
];
const pages: Record<string, [string, string, string, string]> = {
  '/dashboard': [
    'Your service, with clarity.',
    'আপনার সেবা, স্পষ্ট তথ্যের সঙ্গে।',
    'Everything you need to prepare, verify, and keep a record.',
    'প্রস্তুতি নিন, তথ্য যাচাই করুন এবং প্রমাণ গুছিয়ে রাখুন।',
  ],
  '/document-check': [
    'A little checking. A clearer next step.',
    'আগে যাচাই, তারপর পরবর্তী ধাপ।',
    'Extract, review, and compare your synthetic documents.',
    'কাল্পনিক কাগজপত্র থেকে তথ্য পড়ুন, নিশ্চিত করুন এবং তুলনা করুন।',
  ],
  '/requirements': [
    'Know what to prepare.',
    'কী প্রস্তুত করতে হবে জানুন।',
    'A conditional checklist, connected to published official sources.',
    'আপনার পরিস্থিতি অনুযায়ী প্রকাশিত সরকারি উৎসের তালিকা।',
  ],
  '/requirement-checker': [
    'Asked for something extra?',
    'বাড়তি কোনো কাগজ চেয়েছে?',
    'Find what the available guidance actually supports.',
    'প্রকাশিত তথ্য কী বলছে যাচাই করুন।',
  ],
  '/assistant': [
    'Answers with evidence.',
    'প্রমাণসহ উত্তর।',
    'Ask in Bengali, English or Banglish. See supporting sources or request official clarification.',
    'বাংলা, ইংরেজি বা বাংলিশে জিজ্ঞাসা করুন। প্রাসঙ্গিক উৎস দেখুন, অথবা সরকারি ব্যাখ্যা চান।',
  ],
  '/journey': [
    'Keep the whole story together.',
    'সব ঘটনা একসঙ্গে রাখুন।',
    'A personal record of each step, request, and response.',
    'প্রতিটি ধাপ, অনুরোধ এবং উত্তরের নিজস্ব রেকর্ড।',
  ],
  '/clarification': [
    'Ask clearly. Move forward.',
    'স্পষ্ট ব্যাখ্যা চান। এগিয়ে যান।',
    'Prepare a respectful, editable request for clarification.',
    'বিনয়ের সঙ্গে ব্যাখ্যা চাওয়ার সম্পাদনাযোগ্য খসড়া।',
  ],
  '/sources': [
    'Trust starts at the source.',
    'বিশ্বাসের শুরু উৎস থেকে।',
    'Inspect the passages, versions, and limits behind every check.',
    'প্রতিটি যাচাইয়ের উৎস, সংস্করণ এবং সীমাবদ্ধতা দেখুন।',
  ],
  '/docs': [
    'Built to be inspectable.',
    'প্রতিটি ধাপ দেখা যায়।',
    'The implementation, evidence, and honest limits of CivicProof AI.',
    'বাস্তবায়ন, প্রমাণ এবং বর্তমান সীমাবদ্ধতা।',
  ],
  '/settings': [
    'Your workspace. Your control.',
    'আপনার কাজ, আপনার নিয়ন্ত্রণ।',
    'Manage language, exports, and the records in this browser tab.',
    'ভাষা, এক্সপোর্ট এবং এই ট্যাবের তথ্য পরিচালনা করুন।',
  ],
  '/services': [
    'One service. Done thoughtfully.',
    'একটি সেবা, যত্নের সঙ্গে।',
    'Focused support for Bangladesh e-Passport re-issue.',
    'বাংলাদেশ ই-পাসপোর্ট রি-ইস্যুর প্রস্তুতিতে সহায়তা।',
  ],
  '/evaluation': [
    'Judge evaluation results',
    'জজ মূল্যায়নের ফলাফল',
    'Machine-generated benchmark results, failures first.',
    'সরাসরি তৈরি হওয়া বেঞ্চমার্ক ফলাফল, ব্যর্থতা সবার আগে।',
  ],
  '/architecture': [
    'System architecture',
    'সিস্টেম আর্কিটেকচার',
    'What is implemented and tested today — and what remains planned.',
    'আজ কী বাস্তবায়িত ও পরীক্ষিত, আর কী পরিকল্পিত তা দেখুন।',
  ],
  '/security': [
    'Security & responsible AI',
    'নিরাপত্তা ও দায়িত্বশীল AI',
    'Which controls exist, which do not, and what the boundaries are.',
    'কোন নিয়ন্ত্রণ আছে, কোনটি নেই এবং সীমাগুলো কী।',
  ],
};

function Badge({ children, tone = 'neutral' }: { children: React.ReactNode; tone?: string }) {
  return <span className={'badge ' + tone}>{children}</span>;
}
function SourceLink({ id }: { id: string }) {
  const s = sources.find((x) => x.id === id);
  return s ? (
    <a className="source-link" href={s.url} target="_blank" rel="noreferrer">
      {id}
      <ArrowUpRight size={12} />
    </a>
  ) : null;
}
function saveFile(name: string, text: string, type = 'text/plain;charset=utf-8') {
  const u = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = u;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}
function sampleImage(kind: 'nid' | 'passport') {
  const a = document.createElement('a');
  a.href = '/samples/synthetic-' + kind + '.png';
  a.download = 'civicproof-synthetic-' + kind + '.png';
  a.click();
}

export default function CivicApp() {
  const pathname = usePathname() || '/';
  const router = useRouter();
  const route = pathname === '/' ? '/dashboard' : pathname;
  const [lang, setLang] = useState<'en' | 'bn'>('bn');
  const chooseLanguage = (next: 'en' | 'bn') => {
    // Persist the explicit user choice before any following navigation.
    try { localStorage.setItem('civicproof-language', next); } catch { /* best effort */ }
    setLang(next);
  };
  const t = (en: string, bn: string) => (lang === 'bn' ? bn : en);
  /* Workspace relay: the App Router discards this component on every pathname
     change and the unmounting instance's pending updates die with it. Relayed
     setters write through SYNCHRONOUSLY to the module-level store at call
     time, and the next mount restores the snapshot — so the guided demo,
     extracted fields, timeline and drafts survive navigation. In memory only:
     nothing is ever written to any storage; a reload starts fresh. */
  const relayed = takeWorkspaceSnapshot();
  const [state, setState] = useRelayedState<State>(relayed, 'state', initial);
  const [ready, setReady] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [toast, setToast] = useRelayedState<string>(relayed, 'toast', '');
  const [resetOpen, setResetOpen] = useState(false);
  const [busy, setBusy] = useState('');
  const texts = state.rawTexts;
  const setTexts = (
    v: RawTexts | ((prev: RawTexts) => RawTexts)
  ) => setState((s) => ({ ...s, rawTexts: typeof v === 'function' ? v(s.rawTexts) : v }));
  const [error, setError] = useState('');
  /* Operation generations (Phase 2.4, module-scope since v2.6.1): every new
     operation, upload, question, route change, logout or session clear bumps a
     MODULE-level generation; stale async results — including those held by
     outdated, unmounted component instances — are discarded instead of
     rendered, and can never write into the module-level relay. */
  const [docMeta, setDocMeta] = useRelayedState<{ nid: DocMeta | null; passport: DocMeta | null }>(
    relayed, 'docMeta', { nid: null, passport: null }
  );
  const [revealNumber, setRevealNumber] = useState<'nid' | 'passport' | null>(null);
  const [demandResult, setDemandResult] = useRelayedState<DemandResult | null>(relayed, 'demandResult', null);
  const [assistantQ, setAssistantQ] = useRelayedState<string>(relayed, 'assistantQ', '');
  const [assistantResult, setAssistantResult] = useRelayedState<AssistantResult | null>(relayed, 'assistantResult', null);
  const [sourceSearch, setSourceSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [showEvent, setShowEvent] = useState(false);
  const [eventType, setEventType] = useState('Additional-document request');
  const [eventDesc, setEventDesc] = useState('');
  const [eventAttachment, setEventAttachment] = useState('');
  const [attachmentName, setAttachmentName] = useState('');
  const [letterName, setLetterName] = useRelayedState<string>(relayed, 'letterName', 'Amina Rahman');
  const [letterRef, setLetterRef] = useRelayedState<string>(relayed, 'letterRef', 'DEMO-CASE-001');
  const [letterLang, setLetterLang] = useRelayedState<'en' | 'bn'>(relayed, 'letterLang', 'bn');
  const [evalReport, setEvalReport] = useState<EvalReport | null>(null);
  const [storageError, setStorageError] = useState(false);
  const [demoStep, setDemoStep] = useRelayedState<number>(relayed, 'demoStep', 0);
  const [demoConfirmOpen, setDemoConfirmOpen] = useState(false);
  const [textOrigin, setTextOrigin] = useRelayedState<{ nid: string; passport: string }>(
    relayed, 'textOrigin', { nid: '', passport: '' }
  );

  /* eslint-disable react-hooks/set-state-in-effect -- One-time, mount-time
     synchronization with browser sessionStorage. Server rendering cannot read
     sessionStorage, and no event handler exists to carry the restored case, so
     effect-time setState is the intentional SSR-safe React pattern here.
     Phase 2.3: only the versioned minimal allowlist is restored, and unsafe
     legacy keys from older formats are actively removed. */
  useEffect(() => {
    try {
      // Versioned migration: remove every legacy persistence format whose
      // contents could hold names, dates, request text, letters or notes.
      for (const legacyKey of ['civicproof-v1', 'civicproof-state', 'civicproof-case']) {
        sessionStorage.removeItem(legacyKey);
      }
      const s = sessionStorage.getItem('civicproof-v2');
      if (s) {
        const p = JSON.parse(s);
        if (p && p.v === 2 && p.context && p.documents && typeof p.documents === 'object') {
          // Strict allowlist restore: only tri-state context flags and the
          // document-provided booleans ever come back. Fields, letters, the
          // request text, timeline notes and raw OCR text are never persisted.
          setState((prev) => ({ ...prev, context: p.context, documents: p.documents }));
        }
      }
    } catch {
      /* private-browsing or disabled storage: start from the initial state */
    }
    // Language is independent of case storage. An invalid or blocked case
    // snapshot must not reset a valid interface preference.
    try {
      const l = localStorage.getItem('civicproof-language');
      if (l === 'en' || l === 'bn') setLang(l);
    } catch { /* best-effort preference restore */ }
    setReady(true);
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  /* eslint-disable react-hooks/set-state-in-effect -- Write-through
     persistence of the working case to sessionStorage, including the error
     signal when the write fails. This is an external-store sync that only an
     effect can perform; see the React "you might not need an effect" guide.
     Phase 2.3: a strict allowlist replaces the previous broad state copy —
     raw document images, full OCR text, document numbers, names, birth
     dates, raw questions, unredacted letters and arbitrary timeline notes
     are NEVER persisted. */
  useEffect(() => {
    if (!ready) return;
    try {
      const persisted = {
        v: 2 as const,
        context: state.context, // tri-state citizen answers (booleans) only
        documents: state.documents, // "document provided" booleans only
      };
      sessionStorage.setItem('civicproof-v2', JSON.stringify(persisted));
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }, [state, ready]);
  /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => {
    // Do not overwrite the saved preference with the SSR default while the
    // mount-time restore is still pending (including route remounts).
    if (!ready) return;
    document.documentElement.lang = lang;
    try {
      localStorage.setItem('civicproof-language', lang);
    } catch {
      /* language persistence is best-effort */
    }
  }, [lang, ready]);
  useEffect(() => {
    if (!toast) return;
    const timeout = setTimeout(() => setToast(''), 4000);
    return () => clearTimeout(timeout);
  }, [toast]);
  useEffect(() => {
    if (route === '/docs')
      fetch('/reports/evaluation.json')
        .then((r) => (r.ok ? r.json() : null))
        .then((report) => setEvalReport(report ? (report as EvalReport) : null))
        .catch(() => {});
  }, [route]);

  // Clear transient UI state when the route changes. Render-time adjustment of
  // previous-render state (instead of a setState-in-effect) keeps this within
  // the rules and avoids an extra render pass.
  const [lastRoute, setLastRoute] = useState(route);
  if (lastRoute !== route) {
    setLastRoute(route);
    setError('');
    setMobile(false);
  }

  const update = (patch: Partial<State>) => setState((s) => ({ ...s, ...patch }));
  const go = (path: string) => {
    setMobile(false);
    router.push(path);
  };
  const addEvent = (type: string, description: string, attachment = '') => {
    setState((s) => ({
      ...s,
      events: [
        {
          id: crypto.randomUUID(),
          type,
          description,
          attachment,
          at: new Date().toISOString(),
          label: 'Citizen-reported · synthetic',
        },
        ...s.events,
      ],
    }));
    setToast(t('Added to your timeline', 'প্রমাণপঞ্জিতে যোগ হয়েছে'));
  };
  const findings = compareFields(state.fields.nid, state.fields.passport, state.confirmed);
  const mismatches = findings.filter((f) => f.status === 'Known discrepancy').length;
  const requirementRows = evaluateRequirements(state.context, state.documents);
  const activeRows = requirementRows.filter((r) => r.applicable !== false);
  const completed = activeRows.filter((r) => r.status === 'Requirement satisfied').length;
  const registry = registryStats();
  const page = pages[route] || pages['/dashboard'];

  const startDemo = () => {
    setTexts({ ...sampleTexts });
    setTextOrigin({ nid: 'typed-sample', passport: 'typed-sample' });
    update({
      fields: { nid: extractFields(sampleTexts.nid), passport: extractFields(sampleTexts.passport) },
      confirmed: false,
      context: { ...state.context, changes: true },
    });
    go('/document-check');
    setToast(t('Fictional sample loaded. Review the extracted fields.', 'কাল্পনিক নমুনা প্রস্তুত। তথ্য যাচাই করুন।'));
  };

  /** Full guided demonstration: never silently replaces an active session. */
  const launchDemo = () => {
    const activeSession =
      state.fields.nid.name || state.fields.passport.name || state.events.length || state.letter || state.request;
    if (activeSession) {
      setDemoConfirmOpen(true);
      return;
    }
    startGuidedDemo();
  };
  const startGuidedDemo = () => {
    setDemoConfirmOpen(false);
    setTexts({ ...sampleTexts });
    setTextOrigin({ nid: 'typed-sample', passport: 'typed-sample' });
    update({
      fields: { nid: extractFields(sampleTexts.nid), passport: extractFields(sampleTexts.passport) },
      confirmed: false,
      context: { ...GUIDED_DEMO_CONTEXT, changes: true },
      request: 'A bank statement',
      letter: '',
      sourceIds: [],
    });
    setDemoStep(1);
    go('/document-check');
    setToast(t('Guided demo started. All values are synthetic.', 'গাইডেড ডেমো শুরু। সব তথ্য কাল্পনিক।'));
  };
  const exitDemo = () => {
    setDemoStep(0);
    setDemoConfirmOpen(false);
  };
  const demoNext = () => {
    const next = DEMO_STEPS[demoStep];
    if (!next) {
      exitDemo();
      return;
    }
    setDemoStep(next.step);
    go(next.route);
  };
  /** Live OCR on the existing watermarked sample image, honestly labeled. */
  async function runSampleOcr(kind: 'nid' | 'passport') {
    try {
      const res = await fetch('/samples/synthetic-' + kind + '.png');
      if (!res.ok) throw new Error('sample unavailable');
      const blob = await res.blob();
      const file = new File([blob], 'synthetic-' + kind + '.png', { type: blob.type || 'image/png' });
      await recognize(file, kind);
    } catch {
      setError(
        t(
          'Live OCR could not run (the OCR library downloads from a CDN and needs internet). The preloaded typed sample remains available as an honest fallback.',
          'লাইভ OCR চালানো যায়নি (OCR লাইব্রেরি ইন্টারনেট থেকে আসে)। প্রি-লোড করা টাইপ করা নমুনা সত্যতার সঙ্গে উপলব্ধ আছে।'
        )
      );
    }
  }

  /** Apply an extraction result to the workspace (fields + provenance meta). */
  function applyExtraction(
    kind: 'nid' | 'passport',
    text: string,
    opts: { method: DocMeta['method']; words?: Array<{ text: string; confidence: number }>; page?: number; pages?: number; qualityIssues?: string[] }
  ) {
    if (!/\bSYNTHETIC\b/i.test(text) || text.length > 40000) {
      throw new Error(t('Only watermarked fictional documents under 40,000 characters are accepted. Use the included sample.', 'শুধু ৪০,০০০ অক্ষরের কম ওয়াটারমার্কযুক্ত কাল্পনিক নথি গ্রহণযোগ্য। নমুনা ব্যবহার করুন।'));
    }
    const structured = extractTyped(text, { extractionMethod: opts.method, words: opts.words, page: opts.page } as never);
    const classification = classifyDocument(text, { uploadSlot: kind });
    const docType = classification.documentType === 'UNKNOWN' ? 'UNKNOWN' : classification.documentType;
    const fields: Fields = {
      name: structured.fields.name.value ?? '',
      dob: structured.fields.dob.value ?? '',
      synthetic: /synthetic/i.test(text),
      type: docType,
    };
    const number = structured.fields.documentNumber.value;
    const meta: DocMeta = {
      method: opts.method,
      documentType: docType,
      slotMismatch: classification.mismatchWarning,
      typeUncertainty: classification.uncertainty,
      fieldConfidence: {
        name: structured.fields.name.confidence,
        dob: structured.fields.dob.confidence,
        documentNumber: structured.fields.documentNumber.confidence,
      },
      maskedNumber: number ? (docType === 'PASSPORT' ? maskPassport(number) : maskNid(number)) : '',
      warnings: structured.warnings,
      qualityIssues: opts.qualityIssues || [],
      pages: opts.pages || 1,
    };
    setState((s) => ({ ...s, fields: { ...s.fields, [kind]: fields }, confirmed: false }));
    setDocMeta((m) => ({ ...m, [kind]: meta }));
    setTexts((s) => ({ ...s, [kind]: text }));
  }

  /**
   * First hand-typed value on a slot with no extraction provenance records
   * the honest "Manual entry" source (v2.7.0 review fix: user-entered values
   * get their own label; imported text files are no longer mislabeled).
   * Edits after a real extraction keep the original provenance.
   */
  function markManualEntry(kind: 'nid' | 'passport') {
    setDocMeta((m) =>
      m[kind]
        ? m
        : {
            ...m,
            [kind]: {
              method: 'MANUAL_ENTRY',
              documentType: 'UNKNOWN',
              slotMismatch: null,
              typeUncertainty: null,
              fieldConfidence: { name: null, dob: null, documentNumber: null },
              maskedNumber: '',
              warnings: [],
              qualityIssues: [],
              pages: 1,
            },
          }
    );
  }

  /* Unmount invalidation (v2.6.1): the App Router unmounts this component on
     every pathname change, so cleanup here covers BOTH "component unmounted"
     and "route changed": every pending assistant/demand/OCR operation of this
     instance is invalidated and its network request aborted — a late
     callback from an outdated instance can never write into the relay. */
  useEffect(() => {
    return () => {
      invalidateWorkspaceOperations();
    };
  }, []);

  async function recognize(file: File, kind: 'nid' | 'passport') {
    setError('');
    setBusy(kind);
    // Operation-generation guard (module-scope): a newer upload, route
    // change, logout or session clear invalidates this run's results —
    // including runs still pending inside unmounted instances.
    const generation = ++ocrGeneration;
    claimOcrBusy(generation);
    const stillCurrent = () => generation === ocrGeneration;
    try {
      const bytes = new Uint8Array(await file.slice(0, 8).arrayBuffer());
      if (!stillCurrent()) return;
      // Reject invalid MIME, signature and compressed size before decoding.
      const preflight = validateFileInput({ mime: file.type, size: file.size, bytes });
      if (!preflight.ok) throw new Error(preflight.error || 'File rejected by validation.');
      let dimensions: { width: number; height: number } | undefined;
      let qualityIssues: string[] = [];
      if (file.type === 'image/png' || file.type === 'image/jpeg') {
        const bitmap = await createImageBitmap(file);
        try {
          dimensions = { width: bitmap.width, height: bitmap.height };
          // Measured quality pre-check on a downsampled canvas (heuristic).
          const scale = Math.min(1, 256 / Math.max(bitmap.width, bitmap.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(bitmap.width * scale));
          canvas.height = Math.max(1, Math.round(bitmap.height * scale));
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            const grid = luminanceGrid(ctx.getImageData(0, 0, canvas.width, canvas.height), 1);
            qualityIssues = assessImageQuality({ width: bitmap.width, height: bitmap.height, luminance: grid }).issues;
          }
        } finally {
          bitmap.close();
        }
      }
      const checked = validateFileInput({ mime: file.type, size: file.size, bytes, dimensions });
      if (!checked.ok) throw new Error(checked.error || 'File rejected by validation.');
      if (qualityIssues.length > 0) {
        setToast(qualityIssues[0] + ' ' + t('Proceed, but review every value carefully.', 'এগোন, তবে প্রতিটি তথ্য ভালোভাবে দেখুন।'));
      }
      let text = '';
      let method: DocMeta['method'] = 'IMAGE_OCR';
      let words: Array<{ text: string; confidence: number }> = [];
      let ocrConfidence: number | null = null;
      let pages = 1;
      let fieldPage: number | undefined;
      if (file.type === 'text/plain') {
        // Plain-text import: the file was READ from disk — the values are not
        // hand-typed. Provenance says "Imported text file" (v2.7.0 review fix:
        // MANUAL_ENTRY is reserved for values the user types themselves).
        text = await file.text();
        method = 'IMPORTED_TEXT';
      } else {
        let input: File | string = file;
        if (file.type === 'application/pdf') {
          const pdfUrl = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs';
          const pdfjs = await import(/* webpackIgnore: true */ /* @vite-ignore */ pdfUrl);
          pdfjs.GlobalWorkerOptions.workerSrc =
            'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
          const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }).promise;
          if (pdf.numPages > 5) throw new Error('Maximum 5 PDF pages.');
          pages = pdf.numPages;
          const pageTexts: string[] = [];
          for (let i = 1; i <= pdf.numPages; i++) {
            const pg = await pdf.getPage(i);
            const content = await pg.getTextContent();
            pageTexts.push(content.items.map((v: { str: string; hasEOL?: boolean }) => v.str + (v.hasEOL ? '\n' : ' ')).join(''));
          }
          // Extraction quality by field coverage (Bengali OR English labels on
          // any page), never by English labels alone.
          const coverage = pageTexts.map((pt) => extractTyped(pt, {}));
          const namePage = pageTexts.findIndex((_, i) => coverage[i].fields.name.value);
          const dobPage = pageTexts.findIndex((_, i) => coverage[i].fields.dob.value);
          if (namePage >= 0 || dobPage >= 0) {
            method = 'PDF_TEXT';
            fieldPage = Math.max(namePage, dobPage) + 1 || 1;
            text = pageTexts.join('\n');
          } else {
            // Scanned PDF: OCR pages (bounded to 2) until fields appear.
            method = 'SCANNED_PDF_OCR';
            const upTo = Math.min(pdf.numPages, 2);
            for (let i = 1; i <= upTo; i++) {
              const pg = await pdf.getPage(i);
              const vp = pg.getViewport({ scale: 2 });
              const canvas = document.createElement('canvas');
              canvas.width = vp.width;
              canvas.height = vp.height;
              await pg.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
              const ocr = await recognizeImage(canvas.toDataURL());
              text += (text ? '\n' : '') + ocr.text;
              words = words.concat(ocr.words);
              ocrConfidence = ocr.confidence;
              fieldPage = i;
              const found = extractTyped(text, {});
              if (found.fields.name.value && found.fields.dob.value) break;
            }
            input = '';
          }
        }
        if (!text && input) {
          const ocr = await recognizeImage(input);
          text = ocr.text;
          words = ocr.words;
          ocrConfidence = ocr.confidence;
          fieldPage = 1;
        }
      }
      if (!stillCurrent()) return; // a newer operation invalidated this run
      if (ocrConfidence != null) {
        setToast(`OCR recognition confidence ${Math.round(ocrConfidence)}% — ${t('review every value', 'প্রতিটি তথ্য যাচাই করুন')}`);
      }
      applyExtraction(kind, text, { method, words, page: fieldPage, pages, qualityIssues });
      setTextOrigin((o) => ({ ...o, [kind]: 'ocr' }));
    } catch (e) {
      if (!stillCurrent()) return; // stale error from a superseded run
      const message = e instanceof Error ? e.message : 'Extraction failed. Try a watermarked TXT sample.';
      setError(message);
    } finally {
      // Busy-ownership release (v2.6.2): an invalidated OCR run (session
      // clear, route change with the instance still mounted) releases the
      // flag it holds; a NEWER upload took ownership and releases it itself.
      if (releaseOcrBusy(generation)) setBusy('');
    }
  }

  async function runDemand() {
    setError('');
    setBusy('check');
    // Generation + abort guard (v2.6.1): a pending demand check is
    // invalidated by a newer check, a route change/unmount, a session clear
    // or an account switch — its late response can never write stale
    // sourceIds or guidance into the working state or the relay.
    const generation = ++demandGeneration;
    claimDemandBusy(generation);
    demandAbortController?.abort();
    const controller = new AbortController();
    demandAbortController = controller;
    try {
      const response = await fetch('/api/evidence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'check', query: state.request, context: state.context }),
        signal: controller.signal,
      });
      const result: DemandResult = await response.json();
      if (generation !== demandGeneration) return; // a newer operation won
      if (!response.ok) throw new Error(result.error || 'Could not complete the check. Please retry.');
      setDemandResult(result);
      update({ sourceIds: [...new Set<string>(result.matches.map((m) => m.source))] });
    } catch (e) {
      if (generation !== demandGeneration) return; // stale error, ignore
      const message = e instanceof Error ? e.message : 'Could not complete the check. Please retry.';
      setError(message);
    } finally {
      if (releaseDemandBusy(generation)) setBusy('');
    }
  }

  async function runAssistant() {
    setError('');
    setBusy('ask');
    // Generation + abort guard (module-scope since v2.6.1): stale responses
    // after a new question, a question edit, a route change, a session clear
    // or an account switch are discarded instead of rendered — including
    // responses still pending inside outdated, unmounted instances.
    const generation = ++assistantGeneration;
    claimAssistantBusy(generation);
    assistantAbortController?.abort();
    const controller = new AbortController();
    assistantAbortController = controller;
    try {
      const response = await fetch('/api/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: assistantQ, context: state.context }),
        signal: controller.signal,
      });
      const result: AssistantResult = await response.json();
      if (generation !== assistantGeneration) return; // a newer question won
      if (!response.ok) throw new Error(result.error || 'The assistant is unavailable. Please retry.');
      setAssistantResult(result);
    } catch (e) {
      if (generation !== assistantGeneration) return; // stale error, ignore
      const message = e instanceof Error ? e.message : 'The assistant is unavailable. Please retry.';
      setError(message);
    } finally {
      // Release the busy flag when this run still owns it — an aborted run
      // (question edited mid-flight, session cleared) releases it too, so
      // the Ask button can never stay permanently disabled.
      if (releaseAssistantBusy(generation)) setBusy('');
    }
  }

  const renderFinding = (f: Finding) => (
    <div className="finding" key={f.field}>
      <div className={'iconbox ' + (f.status === 'Known discrepancy' ? 'amber' : 'sage')}>
        {f.status === 'Known discrepancy' ? <AlertTriangle size={18} /> : <CheckCircle2 size={18} />}
      </div>
      <div>
        <h4>
          {f.field === 'name' ? t('Name comparison', 'নামের তুলনা') : t('Date of birth', 'জন্মতারিখ')}{' '}
          <Badge
            tone={
              f.status === 'Known discrepancy'
                ? 'warning'
                : f.status === 'Consistent'
                  ? 'green'
                  : 'neutral'
            }
          >
            {f.status}
          </Badge>
        </h4>
        <p>{f.message}</p>
        <details>
          <summary>
            {t('Inspect evidence', 'প্রমাণের বিস্তারিত')} <ChevronDown size={12} />
          </summary>
          <div className="detail">
            Original: {f.original.join(' ↔ ') || '—'}
            <br />
            Normalized: {f.normalized.map((v) => v || '—').join(' ↔ ')}
            <br />
            Rule: {f.rule} · <SourceLink id={f.source} />
          </div>
        </details>
      </div>
    </div>
  );

  return (
    <div className="app-shell">
      {mobile && <button className="sidebar-overlay" aria-label="Close menu" onClick={() => setMobile(false)} />}
      <aside id="workspace-navigation" className={'sidebar ' + (mobile ? 'open' : '')}>
        <Link className="brand" href="/" onClick={(e) => { e.preventDefault(); go('/'); }}>
          <span className="brand-mark">
            <ShieldCheck size={26} />
          </span>
          <div>
            CivicProof<span className="ai-word"> AI</span>
            <small>EVIDENCE BEFORE ACTION</small>
          </div>
        </Link>
        <div className="workspace">
          <div className="workspace-icon">
            <Files size={18} />
          </div>
          <div>
            <strong>{t('Citizen workspace', 'নাগরিকের কর্মপরিসর')}</strong>
            <small>{t('Synthetic demonstration', 'কাল্পনিক তথ্যের ডেমো')}</small>
          </div>
        </div>
        <div className="nav-scroll">
        <div className="nav-label">{t('YOUR WORKSPACE', 'আপনার কাজ')}</div>
        <nav aria-label={t('Workspace navigation', 'কর্মপরিসর নেভিগেশন')}>
          {nav.map(([path, en, bn, Icon]) => (
            <Link
              href={path}
              key={path}
              className={'nav-item ' + (route === path ? 'active' : '')}
              onClick={(e) => { e.preventDefault(); go(path); }}
            >
              <Icon size={18} />
              <span>{t(en, bn)}</span>
              {path === '/document-check' && mismatches > 0 && <i className="nav-count">{mismatches}</i>}
            </Link>
          ))}
        </nav>
        <div className="nav-label resources-label">{t('RESOURCES', 'তথ্য ও সহায়তা')}</div>
        <nav aria-label={t('Resources and support', 'তথ্য ও সহায়তা')}>
          {secondary.map(([path, en, bn, Icon]) => (
            <Link
              href={path}
              key={path}
              className={'nav-item ' + (route === path ? 'active' : '')}
              onClick={(e) => { e.preventDefault(); go(path); }}
            >
              <Icon size={18} />
              <span>{t(en, bn)}</span>
            </Link>
          ))}
        </nav>
        <div className="nav-label resources-label">{t('JUDGE EVIDENCE PORTAL', 'জজ এভিডেন্স পোর্টাল')}</div>
        <nav aria-label={t('Judge evidence portal', 'জজ এভিডেন্স পোর্টাল')}>
          {judgeNav.map(([path, en, bn, Icon]) => (
            <Link
              href={path}
              key={path}
              className={'nav-item ' + (route === path ? 'active' : '')}
              onClick={(e) => { e.preventDefault(); go(path); }}
            >
              <Icon size={18} />
              <span>{t(en, bn)}</span>
            </Link>
          ))}
        </nav>
        </div>
        <div className="sidebar-bottom">
          <div className="privacy-note">
            <LockKeyhole size={18} />
            <div>
              <strong>{t('Your records stay yours', 'আপনার তথ্য আপনারই')}</strong>
              <p>
                {t(
                  'Demo records stay in this tab. No real identity documents.',
                  'ডেমোর তথ্য এই ট্যাবেই থাকে। বাস্তব পরিচয়পত্র নয়।'
                )}
              </p>
            </div>
          </div>
          <button className="profile" onClick={() => go('/settings')}>
            <span className="avatar">AG</span>
            <span>
              <strong>{t('AGI · Demo workspace', 'AGI · ডেমো কর্মপরিসর')}</strong>
              <small>{t('Independent civic technology', 'স্বাধীন নাগরিক প্রযুক্তি')}</small>
            </span>
            <Settings size={16} />
          </button>
        </div>
      </aside>
      <div className="app-body">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="mobile-toggle icon-button"
              onClick={() => setMobile(true)}
              aria-label="Open navigation"
              aria-expanded={mobile}
              aria-controls="workspace-navigation"
            >
              <Menu size={21} />
            </button>
            <Link href="/dashboard" onClick={(e) => { e.preventDefault(); go('/dashboard'); }}>
              {t('Workspace', 'কর্মপরিসর')}
            </Link>
            <ChevronRight size={14} />
            <strong>{route === '/dashboard' ? t('Overview', 'ওভারভিউ') : t(page[0], page[1])}</strong>
          </div>
          <div className="top-actions">
            <span className="demo-indicator">
              <span />
              {t('SYNTHETIC DEMO', 'কাল্পনিক ডেমো')}
            </span>
            <button className="language-button" onClick={() => chooseLanguage(lang === 'en' ? 'bn' : 'en')}>
              <Globe size={15} />
              {lang === 'en' ? 'বাংলা' : 'English'}
            </button>
            <Link
              className="help-button"
              href="/docs"
              onClick={(e) => { e.preventDefault(); go('/docs'); }}
              aria-label="Help and documentation"
            >
              <LifeBuoy size={18} />
            </Link>
          </div>
        </header>
        <main className="main">
          <div className="page-heading">
            <div>
              <div className="eyebrow">
                {t(
                  'CITIZEN SERVICE EVIDENCE & ACCOUNTABILITY',
                  'নাগরিক সেবার প্রমাণ ও জবাবদিহিতা'
                )}
              </div>
              <h1>{t(page[0], page[1])}</h1>
              <p>{t(page[2], page[3])}</p>
            </div>
            <Link href="/services" className="service-pill" onClick={(e) => { e.preventDefault(); go('/services'); }}>
              <span className="mini-icon">
                <BookOpen size={16} />
              </span>
              <div>
                <small>{t('CURRENT SERVICE', 'বর্তমান সেবা')}</small>
                <strong>{t('e-Passport re-issue', 'ই-পাসপোর্ট রি-ইস্যু')}</strong>
              </div>
            </Link>
          </div>
          {demoStep > 0 && (
            <section className="panel demo-banner" data-testid="guided-demo-banner">
              <div className="demo-progress" aria-hidden="true">
                {DEMO_STEPS.map((d) => (
                  <span key={d.step} className={d.step < demoStep ? 'done' : d.step === demoStep ? 'current' : ''} />
                ))}
              </div>
              <div>
                <Badge tone="green">
                  {t('GUIDED DEMO · STEP ' + demoStep + ' OF ' + DEMO_STEPS.length, 'গাইডেড ডেমো · ধাপ ' + demoStep + ' / ' + DEMO_STEPS.length)}
                </Badge>
                <h3>{t(DEMO_STEPS[demoStep - 1].title, DEMO_STEPS[demoStep - 1].titleBn)}</h3>
                <p>{t(DEMO_STEPS[demoStep - 1].hint, DEMO_STEPS[demoStep - 1].hintBn)}</p>
              </div>
              <div className="button-row">
                {demoStep < DEMO_STEPS.length ? (
                  <button className="button primary small" onClick={demoNext}>
                    {t('Next step', 'পরবর্তী ধাপ')}
                    <ArrowRight size={14} />
                  </button>
                ) : (
                  <button className="button primary small" onClick={exitDemo}>
                    <CheckCircle2 size={14} />
                    {t('Finish demo', 'ডেমো শেষ করুন')}
                  </button>
                )}
                <button className="button secondary small" onClick={exitDemo}>
                  {t('Exit demo', 'ডেমো বন্ধ করুন')}
                </button>
              </div>
              <p className="microcopy">
                {t(
                  'Every value in this scenario is synthetic (Amina Rahman / Amina Rahaman, 1998-04-12). Statistics on the dashboard come from the actual loaded state; nothing is confirmed for you.',
                  'এই দৃশ্যের সব তথ্য কাল্পনিক (Amina Rahman / Amina Rahaman, 1998-04-12)। ড্যাশবোর্ডের পরিসংখ্যান প্রকৃত লোড হওয়া অবস্থা থেকে আসে; কিছুই আপনার হয়ে নিশ্চিত করা হয় না।'
                )}
              </p>
            </section>
          )}
          {demoConfirmOpen && (
            <section className="panel demo-confirm">
              <div>
                <h3>{t('Replace the current session with the guided demo?', 'বর্তমান সেশন মুছে গাইডেড ডেমো চালু করবেন?')}</h3>
                <p>
                  {t(
                    'This tab already has a working case (documents, events or a draft). Starting the guided demo replaces it with the synthetic demo scenario. Export your records first if you need them.',
                    'এই ট্যাবে একটি চলমান কেস আছে। গাইডেড ডেমো শুরু করলে তা কাল্পনিক ডেমো দৃশ্য দিয়ে প্রতিস্থাপিত হবে। দরকার হলে আগে এক্সপোর্ট করুন।'
                  )}
                </p>
              </div>
              <div className="button-row">
                <button className="button primary small" onClick={startGuidedDemo}>
                  {t('Start guided demo', 'গাইডেড ডেমো শুরু করুন')}
                </button>
                <button className="button secondary small" onClick={() => setDemoConfirmOpen(false)}>
                  {t('Keep my session', 'আমার সেশন রাখুন')}
                </button>
              </div>
            </section>
          )}
          {storageError && (
            <div className="notice amber">
              <AlertTriangle size={18} />
              {t(
                'Browser storage is full or unavailable. Export your records before leaving.',
                'ব্রাউজারে তথ্য রাখা যাচ্ছে না। ট্যাব বন্ধের আগে এক্সপোর্ট করুন।'
              )}
            </div>
          )}
          {error && (
            <div className="notice error" role="alert">
              <AlertTriangle size={18} />
              {error}
              <button className="icon-button" onClick={() => setError('')} aria-label="Dismiss error">
                <X size={16} />
              </button>
            </div>
          )}
          {(route === '/dashboard' || !pages[route]) && (
            <>
              <section className="hero">
                <div className="hero-copy">
                  <Badge tone="green">
                    <ShieldCheck size={13} />
                    {t('PREPARE WITH CONFIDENCE', 'আত্মবিশ্বাসের সঙ্গে প্রস্তুতি নিন')}
                  </Badge>
                  <h2>
                    {t('Less uncertainty.', 'অনিশ্চয়তা কমুক।')}
                    <br />
                    <span>{t('More evidence.', 'প্রমাণ বাড়ুক।')}</span>
                  </h2>
                  <p>
                    {t(
                      'Check your documents, understand the requirements, and keep every step connected to its source.',
                      'কাগজপত্র যাচাই করুন, প্রয়োজনীয় তথ্য বুঝুন এবং প্রতিটি ধাপের উৎস সংরক্ষণ করুন।'
                    )}
                  </p>
                  <div className="button-row">
                    <button className="button primary" onClick={() => go('/document-check')}>
                      <ScanLine size={17} />
                      {t('Start document check', 'কাগজপত্র যাচাই করুন')}
                      <ArrowRight size={16} />
                    </button>
                    <button className="button secondary" data-testid="launch-guided-demo" onClick={launchDemo}>
                      <Sparkles size={17} />
                      {t('Launch guided demo', 'গাইডেড ডেমো শুরু করুন')}
                      <ArrowUpRight size={16} />
                    </button>
                  </div>
                  <p className="microcopy">
                    {t(
                      'The guided demo preloads typed fictional documents. Use the separate Live OCR button to extract the sample images, confirm fields, then compare and inspect evidence.',
                      'গাইডেড ডেমো টাইপ করা কাল্পনিক তথ্য লোড করে। নমুনা ছবিতে আসল OCR চালাতে আলাদা বোতাম চাপুন, তথ্য নিশ্চিত করে তুলনা ও প্রমাণ দেখুন।'
                    )}
                  </p>
                  <div className="button-row"><Link className="button secondary" href="/transparency">{t('Public service transparency', 'সরকারি সেবার স্বচ্ছতা')} <ArrowUpRight size={16} /></Link></div>
                  <div className="hero-foot">
                    <LockKeyhole size={13} />
                    {t(
                      'Synthetic documents only. Nothing is submitted to government.',
                      'শুধু কাল্পনিক কাগজপত্র। সরকারে কিছু পাঠানো হয় না।'
                    )}
                  </div>
                </div>
                <div className="proof-illustration" aria-hidden="true">
                  <div className="orbit one" />
                  <div className="orbit two" />
                  <div className="proof-sheet back" />
                  <div className="proof-sheet">
                    <div className="sheet-top">
                      <span className="sheet-icon">
                        <FileText size={21} />
                      </span>
                      <span className="sheet-label">
                        DOCUMENT PREFLIGHT
                        <small>DEMO-CASE-001</small>
                      </span>
                      <MoreDots />
                    </div>
                    <div className="sheet-lines">
                      <i />
                      <i />
                      <i />
                    </div>
                    <div className="sheet-check">
                      <CheckCircle2 size={17} />
                      <span>{t('Original values preserved', 'মূল তথ্য অক্ষত')}</span>
                      <Check size={14} />
                    </div>
                    <div className="sheet-check">
                      <CheckCircle2 size={17} />
                      <span>{t('Official sources linked', 'সরকারি উৎস সংযুক্ত')}</span>
                      <Check size={14} />
                    </div>
                    <div className="sheet-check">
                      <Eye size={17} />
                      <span>{t('You confirm every field', 'প্রতিটি তথ্য আপনি নিশ্চিত করেন')}</span>
                      <ChevronRight size={14} />
                    </div>
                    <div className="sheet-bottom">
                      <span className="connected-dot" />
                      EVIDENCE-FIRST BY DESIGN
                    </div>
                  </div>
                  <div className="floating-proof">
                    <ShieldCheck size={23} />
                    <div>
                      {t('Traceable by design', 'উৎস পর্যন্ত অনুসরণযোগ্য')}
                      <small>{t('Source → check → next step', 'উৎস → যাচাই → পরবর্তী ধাপ')}</small>
                    </div>
                  </div>
                </div>
              </section>
              <JudgeStrip lang={lang} />
              <div className="stats">
                <Stat
                  icon={Files}
                  value={Object.values(state.fields)
                    .filter((f) => f.name)
                    .length.toString()
                    .padStart(2, '0')}
                  label={t('Documents prepared', 'কাগজপত্র প্রস্তুত')}
                  foot={t('User confirmation required', 'আপনার নিশ্চিতকরণ প্রয়োজন')}
                />
                <Stat
                  icon={ClipboardCheck}
                  value={completed + '/' + activeRows.length}
                  label={t('Checklist items ready', 'তালিকার প্রস্তুত বিষয়')}
                  foot={t('Based on your case details', 'আপনার দেওয়া তথ্য অনুযায়ী')}
                />
                <Stat
                  icon={GitBranch}
                  value={state.events.length.toString().padStart(2, '0')}
                  label={t('Evidence events', 'প্রমাণের ঘটনা')}
                  foot={t('Citizen-reported records', 'নাগরিকের নিজস্ব বর্ণনা')}
                />
                <Stat
                  icon={Database}
                  value={registry.retrieved.toString().padStart(2, '0')}
                  label={t('Retrievable sources', 'বিষয়বস্তুসহ প্রাপ্ত উৎস')}
                  foot={t(
                    registry.retrieved + ' of ' + registry.registered + ' registered sources retrievable',
                    registry.registered + 'টি নিবন্ধিত উৎসের মধ্যে ' + registry.retrieved + 'টি বিষয়বস্তুসহ প্রাপ্ত'
                  )}
                />
              </div>
              <div className="dashboard-grid">
                <section className="panel">
                  <div className="panel-title">
                    <div>
                      <span className="eyebrow">{t('A CLEAR WAY FORWARD', 'পরিষ্কার পথ')}</span>
                      <h3>{t('Your preparation checklist', 'আপনার প্রস্তুতির ধাপ')}</h3>
                    </div>
                    <Badge>{t('3 steps', '৩টি ধাপ')}</Badge>
                  </div>
                  <div className="steps">
                    {(
                      [
                        ['01', 'Check your documents', 'কাগজপত্র যাচাই করুন', 'Compare names and dates before you apply.', 'আবেদনের আগে নাম ও জন্মতারিখ তুলনা করুন।', '/document-check', ScanLine],
                        ['02', 'Understand what applies', 'প্রযোজ্য বিষয়গুলো জানুন', 'See requirements for your circumstances.', 'আপনার পরিস্থিতি অনুযায়ী প্রয়োজনীয় বিষয় দেখুন।', '/requirements', ListChecks],
                        ['03', 'Keep a clear record', 'স্পষ্ট রেকর্ড রাখুন', 'Save requests, receipts, and follow-ups.', 'চাহিদা, রশিদ ও পরবর্তী যোগাযোগের তথ্য রাখুন।', '/journey', GitBranch],
                      ] as const
                    ).map(([n, en, bn, de, db, path]) => (
                      <button className="step" key={n} onClick={() => go(path)}>
                        <span className="step-number">{n}</span>
                        <div>
                          <strong>{t(en, bn)}</strong>
                          <p>{t(de, db)}</p>
                        </div>
                        <ArrowRight size={17} />
                      </button>
                    ))}
                  </div>
                  <div className="panel-footer">
                    <Info size={15} />
                    {t('Preparation support, not an eligibility decision.', 'প্রস্তুতিতে সহায়তা; যোগ্যতার সিদ্ধান্ত নয়।')}
                  </div>
                </section>
                <section className="panel activity-panel">
                  <div className="panel-title">
                    <div>
                      <span className="eyebrow">{t('YOUR SERVICE RECORD', 'আপনার সেবার রেকর্ড')}</span>
                      <h3>{t('Recent activity', 'সাম্প্রতিক ঘটনা')}</h3>
                    </div>
                    <Link href="/journey" className="subtle-link" onClick={(e) => { e.preventDefault(); go('/journey'); }}>
                      {t('View all', 'সব দেখুন')}
                      <ArrowUpRight size={14} />
                    </Link>
                  </div>
                  {state.events.length ? (
                    state.events.slice(0, 3).map((e) => (
                      <div className="activity" key={e.id}>
                        <span className="activity-dot" />
                        <div>
                          <strong>{e.type}</strong>
                          <p>{e.description}</p>
                          <small>
                            {new Date(e.at).toLocaleDateString(lang === 'bn' ? 'bn-BD' : 'en-GB')} ·{' '}
                            {t('Citizen-reported', 'নাগরিকের বর্ণনা')}
                          </small>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="empty compact">
                      <span className="empty-icon">
                        <GitBranch size={25} />
                      </span>
                      <h4>{t('Your story starts here', 'আপনার রেকর্ড শুরু হোক')}</h4>
                      <p>{t('Record your first step to build an evidence trail — or launch the guided demo to see a complete example first.', 'প্রথম ঘটনা যোগ করে প্রমাণপঞ্জি তৈরি করুন — অথবা প্রথমে গাইডেড ডেমো দেখে নিন।')}</p>
                      <button
                        className="button secondary small"
                        onClick={() => {
                          go('/journey');
                          setShowEvent(true);
                        }}
                      >
                        <Plus size={15} />
                        {t('Add your first event', 'প্রথম ঘটনা যোগ করুন')}
                      </button>
                    </div>
                  )}
                </section>
              </div>
              <section className="callout">
                <div className="iconbox sage">
                  <MessageSquareText size={23} />
                </div>
                <div>
                  <h3>{t('An unexpected document request?', 'অপ্রত্যাশিত কাগজপত্রের চাহিদা?')}</h3>
                  <p>{t('Check the published guidance before deciding your next step.', 'পরবর্তী ধাপের আগে প্রকাশিত নির্দেশনা যাচাই করুন।')}</p>
                </div>
                <button className="button secondary" onClick={() => go('/requirement-checker')}>
                  {t('Check a request', 'চাহিদা যাচাই')}
                  <ArrowRight size={15} />
                </button>
              </section>
            </>
          )}
          {route === '/document-check' && (
            <>
              <div className="section-toolbar">
                <div className="inline-meta">
                  <Badge tone="green">{t('01 · DOCUMENT PREFLIGHT', '০১ · কাগজপত্র যাচাই')}</Badge>
                  <span>{t('Local processing · 8 MB per file', 'এই ব্রাউজারেই পড়া হয় · প্রতি ফাইল ৮ MB')}</span>
                </div>
                <button className="button secondary small" onClick={startDemo}>
                  <Command size={14} />
                  {t('Load fictional example', 'কাল্পনিক নমুনা ব্যবহার')}
                </button>
              </div>
              <div className="notice">
                <Shield size={17} />
                <span>
                  {t(
                    'Use only clearly watermarked fictional files. OCR runs locally in your browser (English + Bangla) and never uploads the document anywhere. The SYNTHETIC marker is a demonstration instruction — the engine does not verify it, and a marker never proves that a file contains no real personal data. Review every field before confirming.',
                    'শুধু স্পষ্টভাবে ওয়াটারমার্ক করা কাল্পনিক ফাইল দিন। OCR আপনার ব্রাউজারেই চলে (ইংরেজি ও বাংলা) এবং ডকুমেন্ট কোথাও আপলোড হয় না। SYNTHETIC লেখাটি শুধু ডেমোর নির্দেশ — ইঞ্জিন এটি যাচাই করে না, এবং এটি কখনোই প্রমাণ করে না যে ফাইলে বাস্তব ব্যক্তিগত তথ্য নেই। প্রতিটি তথ্য যাচাই করে নিশ্চিত করুন।'
                  )}
                </span>
              </div>
              <div className="document-grid">
                {(['nid', 'passport'] as const).map((kind, i) => (
                  <section className="panel document-panel" key={kind}>
                    <div className="panel-title">
                      <div className="title-with-icon">
                        <div className="iconbox sage">
                          <Files size={21} />
                        </div>
                        <div>
                          <h3>
                            {kind === 'nid'
                              ? t('National ID sample', 'জাতীয় পরিচয়পত্রের নমুনা')
                              : t('Previous passport sample', 'পুরোনো পাসপোর্টের নমুনা')}
                          </h3>
                          <p>{t('Fictional document ' + (i + 1), 'কাল্পনিক কাগজপত্র ' + (i + 1))}</p>
                        </div>
                      </div>
                      <Badge>
                        {state.fields[kind].name ? t('Extracted', 'তথ্য পড়া হয়েছে') : t('Not added', 'যোগ হয়নি')}
                      </Badge>
                    </div>
                    <label
                      className={'dropzone ' + (busy === kind ? 'loading' : '')}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (e.dataTransfer.files[0]) recognize(e.dataTransfer.files[0], kind);
                      }}
                    >
                      <input
                        type="file"
                        accept="image/png,image/jpeg,application/pdf,text/plain"
                        disabled={!!busy}
                        aria-label={'Upload synthetic ' + kind}
                        onChange={(e) => {
                          if (e.target.files?.[0]) recognize(e.target.files[0], kind);
                          e.target.value = '';
                        }}
                      />
                      <span className="upload-icon">
                        <Upload size={23} />
                      </span>
                      <strong>
                        {busy === kind
                          ? t('Reading document…', 'কাগজপত্র পড়া হচ্ছে…')
                          : t('Drop a synthetic document here', 'কাল্পনিক কাগজপত্র এখানে দিন')}
                      </strong>
                      <p>{t('or click to browse · PNG, JPG, PDF, TXT', 'অথবা ক্লিক করে বেছে নিন · PNG, JPG, PDF, TXT')}</p>
                      <small>{t('OCR downloads require an internet connection.', 'OCR ব্যবহারে ইন্টারনেট প্রয়োজন।')}</small>
                    </label>
                    <div className="sample-downloads">
                      <span>{t('Need a sample?', 'নমুনা দরকার?')}</span>
                      <button onClick={() => sampleImage(kind)}>
                        PNG
                        <Download size={12} />
                      </button>
                      <a href={'/samples/synthetic-' + kind + '.pdf'} download>
                        PDF
                        <Download size={12} />
                      </a>
                      <button onClick={() => saveFile('synthetic-' + kind + '.txt', sampleTexts[kind])}>
                        TXT
                        <Download size={12} />
                      </button>
                    </div>
                    <div className="sample-downloads">
                      <span>{t('Actual OCR demonstration', 'প্রকৃত OCR প্রদর্শন')}</span>
                      <button className="button secondary small" disabled={!!busy} onClick={() => runSampleOcr(kind)}>
                        <ScanLine size={13} />
                        {t('Run live OCR on the watermarked sample', 'ওয়াটারমার্কযুক্ত নমুনায় লাইভ OCR চালান')}
                      </button>
                    </div>
                    <div className="field-editor">
                      <label>
                        {t('Name as printed', 'কাগজে লেখা নাম')}
                        <input
                          value={state.fields[kind].name}
                          placeholder={t('Extract or enter the fictional name', 'কাল্পনিক নাম লিখুন')}
                          maxLength={120}
                          onChange={(e) => {
                            markManualEntry(kind);
                            setState((s) => ({
                              ...s,
                              confirmed: false,
                              fields: { ...s.fields, [kind]: { ...s.fields[kind], name: e.target.value } },
                            }));
                          }}
                        />
                      </label>
                      <label>
                        {t('Date of birth · YYYY-MM-DD', 'জন্মতারিখ · YYYY-MM-DD')}
                        <input
                          value={state.fields[kind].dob}
                          placeholder="1998-04-12"
                          maxLength={30}
                          onChange={(e) => {
                            markManualEntry(kind);
                            setState((s) => ({
                              ...s,
                              confirmed: false,
                              fields: { ...s.fields, [kind]: { ...s.fields[kind], dob: e.target.value } },
                            }));
                          }}
                        />
                      </label>
                      <details>
                        <summary>
                          {t('Extracted text & original values', 'পড়া লেখা ও মূল তথ্য')}
                          <ChevronDown size={12} />
                        </summary>
                        {texts[kind] && (
                          <span className="ocr-origin">
                            {docMeta[kind]
                              ? `${methodLabel(docMeta[kind]!.method)}${docMeta[kind]!.pages > 1 ? ' · p' + docMeta[kind]!.pages : ''}`
                              : textOrigin[kind] === 'ocr'
                                ? t('Live OCR output from the watermarked sample image', 'ওয়াটারমার্কযুক্ত নমুনা ছবি থেকে লাইভ OCR ফলাফল')
                                : t('Preloaded typed sample — not live OCR', 'প্রি-লোড করা টাইপ করা নমুনা — লাইভ OCR নয়')}
                          </span>
                        )}
                        <pre className="ocr-text">
                          {texts[kind] ||
                            t(
                              'No OCR text in this session. Enter only fictional values.',
                              'এই সেশনে OCR লেখা নেই। কেবল কাল্পনিক তথ্য লিখুন।'
                            )}
                        </pre>
                      </details>
                      {docMeta[kind] && (
                        <div className="extraction-meta">
                          <p className="microcopy">
                            {t('Extraction source', 'সংগ্রহের উৎস')}:{' '}
                            <strong>{methodLabel(docMeta[kind]!.method, lang === 'bn')}</strong>
                            {docMeta[kind]!.fieldConfidence.name != null || docMeta[kind]!.fieldConfidence.dob != null ? (
                              <>
                                {' · '}
                                {t('word confidence', 'শব্দ-আত্মবিশ্বাস')}: name {docMeta[kind]!.fieldConfidence.name ?? t('unavailable', 'জানা নেই')}% · dob{' '}
                                {docMeta[kind]!.fieldConfidence.dob ?? t('unavailable', 'জানা নেই')}%
                              </>
                            ) : (
                              ' · ' + t('Confidence unavailable for this extraction method.', 'এই পদ্ধতিতে আত্মবিশ্বাস সংখ্যা নেই।')
                            )}
                          </p>
                          {docMeta[kind]!.maskedNumber && (
                            <p className="microcopy">
                              {t('Document number (masked)', 'নথি নম্বর (মাস্কড)')}:{' '}
                              <strong>
                                {revealNumber === kind
                                  ? (extractTyped(texts[kind] || '', {}).fields.documentNumber.value ?? '')
                                  : docMeta[kind]!.maskedNumber}
                              </strong>{' '}
                              <button
                                className="text-button"
                                onClick={() => setRevealNumber(revealNumber === kind ? null : kind)}
                              >
                                {revealNumber === kind ? t('Hide again', 'আবার লুকান') : t('Reveal in my session', 'আমার সেশনে দেখুন')}
                              </button>
                            </p>
                          )}
                          {docMeta[kind]!.slotMismatch && (
                            <div className="notice">
                              <AlertTriangle size={16} />
                              {docMeta[kind]!.slotMismatch}
                            </div>
                          )}
                          {docMeta[kind]!.typeUncertainty && (
                            <p className="microcopy">
                              ⚠ {docMeta[kind]!.typeUncertainty}{' '}
                              {t('(reported honestly; never guessed)', '(সততার সঙ্গে জানানো হলো; অনুমান করা হয় না)')}
                            </p>
                          )}
                          {docMeta[kind]!.warnings.map((w) => (
                            <p className="microcopy" key={w}>⚠ {w}</p>
                          ))}
                          {docMeta[kind]!.qualityIssues.map((q) => (
                            <p className="microcopy" key={q}>⚠ {q}</p>
                          ))}
                        </div>
                      )}
                    </div>
                  </section>
                ))}
              </div>
              {state.confirmed && docMeta.nid && docMeta.passport && (
                <section className="panel">
                  <div className="panel-title">
                    <h3>{t('Structured comparison (six states)', 'কাঠামোগত তুলনা (ছয় অবস্থা)')}</h3>
                    <Badge>
                      {compareDocuments(
                        {
                          fields: {
                            name: { value: state.fields.nid.name || null, confirmed: true, candidates: [] },
                            dob: { value: state.fields.nid.dob || null, confirmed: true, candidates: [] },
                          },
                          confirmed: true,
                        },
                        {
                          fields: {
                            name: { value: state.fields.passport.name || null, confirmed: true, candidates: [] },
                            dob: { value: state.fields.passport.dob || null, confirmed: true, candidates: [] },
                          },
                          confirmed: true,
                        }
                      ).summary}
                    </Badge>
                  </div>
                  <p className="microcopy">
                    {t(
                      'NID numbers and passport numbers are distinct identifiers and are never compared. Document numbers are masked for display only.',
                      'এনআইডি ও পাসপোর্ট নম্বর আলাদা শনাক্তকারী — কখনো তুলনা করা হয় না। নম্বর কেবল প্রদর্শনের জন্য মাস্কড।'
                    )}
                  </p>
                </section>
              )}
              {state.confirmed && docMeta.nid && docMeta.passport && ['DISCREPANCY', 'NEEDS_REVIEW', 'MISSING'].includes(
                compareDocuments(
                  {
                    fields: {
                      name: { value: state.fields.nid.name || null, confirmed: true, candidates: [] },
                      dob: { value: state.fields.nid.dob || null, confirmed: true, candidates: [] },
                    },
                    confirmed: true,
                  },
                  {
                    fields: {
                      name: { value: state.fields.passport.name || null, confirmed: true, candidates: [] },
                      dob: { value: state.fields.passport.dob || null, confirmed: true, candidates: [] },
                    },
                    confirmed: true,
                  }
                ).summary
              ) && (
                <ReviewRequest
                  findings={[
                    ...(['name', 'dob'] as const).map(field => ({
                      type: field === 'name' ? 'NAME_COMPARISON' : 'DOB_COMPARISON',
                      status: compareDocuments(
                        { fields: { name: {value: state.fields.nid.name || null, confirmed: true, candidates: []}, dob: {value: state.fields.nid.dob || null, confirmed: true, candidates: []} }, confirmed: true },
                        { fields: { name: {value: state.fields.passport.name || null, confirmed: true, candidates: []}, dob: {value: state.fields.passport.dob || null, confirmed: true, candidates: []} }, confirmed: true }
                      ).fields[field].state,
                      confirmed: true,
                    })),
                  ]}
                  evidenceIds={(assistantResult?.evidence || []).map((e) => e.evidenceId).slice(0, 5)}
                  lang={lang}
                />
              )}
              <section className="panel confirmation">
                <div>
                  <h3>{t('You are the final check.', 'আপনার যাচাইই শেষ ধাপ।')}</h3>
                  <p>
                    {t(
                      'Confirm these are fictional values and you have checked both fields. Normalization changes spacing and case; it never treats a similar spelling as the same identity.',
                      'তথ্যগুলো কাল্পনিক এবং দুটি কাগজের তথ্য যাচাই করেছেন বলে নিশ্চিত করুন। কাছাকাছি নামকে একই পরিচয় ধরা হয় না।'
                    )}
                  </p>
                </div>
                <button
                  className="button primary"
                  disabled={!state.fields.nid.name || !state.fields.passport.name || !!busy}
                  onClick={() => {
                    update({ confirmed: true });
                    setToast(t('Fields confirmed. Comparison is ready.', 'তথ্য নিশ্চিত। তুলনা প্রস্তুত।'));
                  }}
                >
                  <CheckCheck size={17} />
                  {state.confirmed ? t('Fields confirmed', 'তথ্য নিশ্চিত হয়েছে') : t('Confirm & compare', 'নিশ্চিত করে তুলনা')}
                </button>
              </section>
              <section className="panel">
                <div className="panel-title">
                  <div>
                    <span className="eyebrow">{t('EVIDENCE ENGINE', 'প্রমাণ যাচাই')}</span>
                    <h3>{t('Field-by-field comparison', 'প্রতিটি তথ্যের তুলনা')}</h3>
                  </div>
                  <Badge tone={mismatches ? 'warning' : 'neutral'}>
                    {state.confirmed
                      ? mismatches
                        ? t('Review needed', 'আরও যাচাই প্রয়োজন')
                        : t('Comparison complete', 'তুলনা শেষ')
                      : t('Awaiting confirmation', 'নিশ্চিতকরণের অপেক্ষায়')}
                  </Badge>
                </div>
                {findings.map(renderFinding)}
                {state.confirmed && (
                  <div className="panel-footer">
                    <button
                      className="text-button"
                      onClick={() => {
                        addEvent(
                          'Document preflight',
                          `Synthetic name/date comparison: ${mismatches} discrepancy finding(s). Values are user-confirmed, not authenticated.`
                        );
                        go('/journey');
                      }}
                    >
                      {t('Save result to timeline', 'ফলাফল প্রমাণপঞ্জিতে রাখুন')}
                      <ArrowRight size={15} />
                    </button>
                  </div>
                )}
              </section>
            </>
          )}
          {route === '/requirements' && (
            <>
              <div className="notice amber">
                <Info size={18} />
                <span>
                  {t(
                    'Source-backed demonstration, not legal clearance. All ' +
                      rules.length +
                      ' mappings await specialist review. The 2024 checklist may have later changes; correction cases are held for clarification.',
                    'এটি সরকারি উৎসভিত্তিক ডেমো, আইনি অনুমোদন নয়। সব নিয়ম বিশেষজ্ঞ পর্যালোচনার অপেক্ষায়। ২০২৪-এর তালিকা বদলাতে পারে; সংশোধনে ব্যাখ্যা প্রয়োজন।'
                  )}
                </span>
              </div>
              <div className="requirements-layout">
                <section className="panel context-panel">
                  <div className="panel-title">
                    <h3>{t('Your circumstances', 'আপনার পরিস্থিতি')}</h3>
                    <Badge>DEMO</Badge>
                  </div>
                  <div className="form-content">
                    <label>
                      {t('Age in years', 'বয়স (বছর)')}
                      <input
                        type="number"
                        min="0"
                        max="120"
                        value={state.context.age}
                        onChange={(e) => update({ context: { ...state.context, age: e.target.value } })}
                      />
                    </label>
                    {(
                      [
                        ['lost', 'Passport lost or stolen', 'পাসপোর্ট হারানো/চুরি'],
                        ['changes', 'Information is changing', 'তথ্য পরিবর্তন'],
                        ['offline', 'Paid fees offline', 'অফলাইনে ফি দেওয়া'],
                        ['technical', 'Technical profession', 'টেকনিক্যাল পেশা'],
                        ['married', 'Changed to married status', 'বিবাহিত অবস্থায় পরিবর্তন'],
                        ['divorced', 'Divorced', 'বিবাহবিচ্ছেদ'],
                        ['adopted', 'Adoption / guardianship', 'দত্তক বা অভিভাবকত্ব'],
                        ['biometrics', 'Missing iris / fingerprints', 'আইরিস/আঙুলের ছাপ অনুপস্থিত'],
                        ['dual', 'Dual citizenship', 'দ্বৈত নাগরিকত্ব'],
                      ] as const
                    ).map(([key, en, bn]) => (
                      <label className="toggle-line" key={key}>
                        <span>{t(en, bn)}</span>
                        <input
                          type="checkbox"
                          checked={!!state.context[key]}
                          onChange={(e) => update({ context: { ...state.context, [key]: e.target.checked } })}
                        />
                      </label>
                    ))}
                    <p className="microcopy">
                      {t(
                        'An unchecked box means “not stated”, not “no”. Unstated conditions stay unknown — never silently treated as false.',
                        'অচিহ্নিত বাক্স মানে “বলা হয়নি”, “না” নয়। নিশ্চিত না করা পর্যন্ত কোনো শর্ত অজানা থাকে — কখনোই মিথ্যা ধরা হয় না।'
                      )}
                    </p>
                  </div>
                </section>
                <section className="panel">
                  <div className="panel-title">
                    <div>
                      <h3>{t('Applicable checklist', 'প্রযোজ্য বিষয়ের তালিকা')}</h3>
                      <p>
                        {completed} / {activeRows.length} {t('marked ready by you', 'আপনার দেওয়া প্রস্তুত তথ্য')}
                      </p>
                    </div>
                    <select aria-label="Filter requirements" value={filter} onChange={(e) => setFilter(e.target.value)}>
                      <option value="all">{t('All rules', 'সব নিয়ম')}</option>
                      <option value="applicable">{t('Applies to this case', 'এই ক্ষেত্রে প্রযোজ্য')}</option>
                      <option value="missing">{t('Missing information', 'তথ্য নেই')}</option>
                    </select>
                  </div>
                  <div className="progress-track">
                    <span style={{ width: (100 * completed) / Math.max(activeRows.length, 1) + '%' }} />
                  </div>
                  <div className="rule-list">
                    {requirementRows
                      .filter(
                        (r) =>
                          filter === 'all' ||
                          (filter === 'applicable' && r.applicable !== false) ||
                          (filter === 'missing' && r.status === 'Missing information')
                      )
                      .map((r) => (
                        <div className={'rule-row ' + (r.applicable === false ? 'muted' : '')} key={r.id}>
                          <label className="rule-check">
                            <input
                              type="checkbox"
                              disabled={r.applicable !== true || ['R14', 'R16'].includes(r.id)}
                              checked={!!state.documents[r.doc]}
                              onChange={(e) => update({ documents: { ...state.documents, [r.doc]: e.target.checked } })}
                            />
                            <span>
                              <strong>{t(r.title, r.bn)}</strong>
                              <small>
                                {r.id} ·{' '}
                                {r.applicable === false
                                  ? t('Condition not met', 'শর্ত মেলেনি')
                                  : t('Citizen-reported readiness', 'আপনার দেওয়া প্রস্তুতির তথ্য')}
                              </small>
                            </span>
                          </label>
                          <div className="rule-meta">
                            <Badge
                              tone={
                                r.status === 'Requirement satisfied'
                                  ? 'green'
                                  : r.status === 'Needs official clarification'
                                    ? 'warning'
                                    : 'neutral'
                              }
                            >
                              {r.status}
                            </Badge>
                            <SourceLink id={r.source} />
                          </div>
                          <details>
                            <summary>
                              {t('Source passage & applicability', 'উৎসের বক্তব্য ও প্রযোজ্যতা')}
                              <ChevronDown size={12} />
                            </summary>
                            <blockquote lang="bn">{r.passage}</blockquote>
                            <p className="detail">
                              Clause {r.clause} · Version {r.sourceVersion}
                              <br />
                              Condition: {r.condition} · {r.review}
                              <br />
                              {r.exception}
                            </p>
                          </details>
                        </div>
                      ))}
                  </div>
                </section>
              </div>
            </>
          )}
          {route === '/assistant' && (
            <div className="checker-layout">
              <section className="panel">
                <div className="panel-title">
                  <h3>{t('Ask CivicProof AI', 'AI সহকারীকে জিজ্ঞাসা করুন')}</h3>
                  <Badge>বাংলা / English / Banglish</Badge>
                </div>
                <div className="form-content">
                  <label>
                    {t('Your question', 'আপনার প্রশ্ন')}
                    <textarea
                      value={assistantQ}
                      maxLength={2000}
                      rows={5}
                      onChange={(e) => {
                        setAssistantQ(e.target.value);
                        setAssistantResult(null);
                        // A question EDIT invalidates any pending assistant
                        // request and aborts its network call: the old
                        // answer can never land below the new question.
                        invalidateAssistant();
                      }}
                      placeholder={t(
                        'For example: my passport is lost and my NID name does not match — what do I need?',
                        'যেমন: পাসপোর্ট হারিয়ে গেছে আর এনআইডির নামও মিলছে না — কী করতে হবে?'
                      )}
                    />
                  </label>
                  <div className="char-counter">
                    {assistantQ.length} / 2000
                  </div>
                  <div className="example-chips">
                    {(
                      [
                        ['amar passport hariye geche, NID er nam mile na', 'বাংলাদেশি বাংলিশ নমুনা'],
                        ['হারানো পাসপোর্টের জন্য কী কাগজ লাগবে?', 'বাংলা নমুনা'],
                        ['how long does MRP delivery take?', 'English sample'],
                      ] as const
                    ).map(([q, label]) => (
                      <button key={q} onClick={() => { setAssistantQ(q); setAssistantResult(null); invalidateAssistant(); }}>
                        {label}
                      </button>
                    ))}
                  </div>
                  <VoiceInput
                    lang={lang}
                    onConfirm={(text) => { setAssistantQ(text); setAssistantResult(null); invalidateAssistant(); }}
                  />
                  <div className="notice">
                    <Info size={16} />
                    {t(
                      'The assistant uses collected official evidence when available and asks for official clarification when evidence is insufficient. Privacy checks run before any external model call. The deterministic engine stays authoritative.',
                      'প্রমাণ থাকলে সহকারী সংগৃহীত সরকারি উৎস ব্যবহার করে; প্রমাণ অপর্যাপ্ত হলে সরকারি ব্যাখ্যা চায়। বাইরের মডেলে পাঠানোর আগে গোপনীয়তা পরীক্ষা হয়। নির্ধারিত নিয়মই চূড়ান্ত।'
                    )}
                  </div>
                  <button className="button primary" disabled={!assistantQ.trim() || !!busy} onClick={runAssistant}>
                    <Sparkles size={17} />
                    {busy === 'ask' ? t('Retrieving evidence…', 'প্রমাণ খোঁজা হচ্ছে…') : t('Ask with evidence', 'প্রমাণসহ জিজ্ঞাসা')}
                  </button>
                  <p className="microcopy">
                    {t(
                      'Supported guidance cites evidence. Uncertain requests remain open for clarification. Nothing is approved, rejected, or authenticated.',
                      'সমর্থিত নির্দেশনায় প্রমাণের উৎস থাকে। অনিশ্চিত বিষয়ে ব্যাখ্যা চাওয়া হয়। কোনো কিছু অনুমোদন, বাতিল বা প্রমাণীকরণ করা হয় না।'
                    )}
                  </p>
                </div>
              </section>
              <section className="panel result-panel">
                {assistantResult ? (
                  <div className="form-content">
                    <div className="panel-title">
                      <h3>
                        {assistantResult.mode === 'compound'
                          ? t('Compound question — parts evaluated separately', 'যৌগিক প্রশ্ন — প্রতিটি অংশ আলাদাভাবে যাচাই')
                          : assistantResult.mode === 'gated'
                            ? t('Gated — no answer assumed', 'গেটেড — কোনো অনুমান নয়')
                            : assistantResult.mode === 'live'
                              ? (assistantResult.claims || []).some((c) => c.validation === 'valid' || c.validation === 'has-exception')
                                ? t('Live AI-assisted explanation', 'লাইভ AI-সহায়িত ব্যাখ্যা')
                                : t('Live model call — no claim survived validation', 'লাইভ মডেল কল — কোনো দাবি যাচাই উত্তীর্ণ হয়নি')
                              : assistantResult.findingStatus === 'ABSTAIN'
                                ? t('Insufficient evidence — needs official clarification', 'প্রমাণ অপর্যাপ্ত — দাপ্তরিক স্পষ্টীকরণ প্রয়োজন')
                                : assistantResult.findingStatus === 'NEEDS_REVIEW'
                                  ? t('Conditional guidance — partially supported', 'শর্তসাপেক্ষ নির্দেশনা — আংশিকভাবে সমর্থিত')
                                  : t('Offline evidence-grounded guidance', 'অফলাইন প্রমাণভিত্তিক নির্দেশনা')}
                      </h3>
                      <Badge tone={assistantResult.mode === 'live' ? ((assistantResult.claims || []).some((c) => c.validation === 'valid' || c.validation === 'has-exception') ? 'sage' : 'amber') : 'neutral'}>
                        {assistantResult.mode === 'live'
                          ? `${(assistantResult.claims || []).filter((c) => c.validation === 'valid' || c.validation === 'has-exception').length}/${(assistantResult.claims || []).length + (assistantResult.rejectedClaims || []).length} model claims validated · ${assistantResult.provider} · ${assistantResult.chatModel}`
                          : assistantResult.mode === 'gated'
                            ? `gated: ${assistantResult.gate}`
                            : assistantResult.mode === 'compound'
                              ? `compound · ${assistantResult.findingStatus || ''}`
                              : `offline · ${assistantResult.findingStatus || 'ABSTAIN'}`}
                      </Badge>
                    </div>
                    <p className="microcopy">
                      {t('Deterministic engine status', 'নির্ধারিত ইঞ্জিনের ফলাফল')}:{' '}
                      <strong>{assistantResult.engineStatus || '—'}</strong> · {t('confidence', 'আত্মবিশ্বাস')}:{' '}
                      <strong>{assistantResult.confidence}</strong> · {t('query language', 'প্রশ্নের ভাষা')}:{' '}
                      <strong>{assistantResult.language}</strong>
                      {assistantResult.findingStatus && (
                        <> · {t('finding status', 'সামগ্রিক ফলাফল')}: <strong>{assistantResult.findingStatus}</strong></>
                      )}
                    </p>
                    <p style={{ whiteSpace: 'pre-wrap' }}>{assistantResult.answer}</p>
                    {assistantResult.note && <p className="microcopy">{assistantResult.note}</p>}
                    {!!assistantResult.sourceLinks?.length && <ul>{assistantResult.sourceLinks.map(link => <li key={link.url}><a href={link.url} target="_blank" rel="noopener noreferrer">{t(link.title, link.bn)}</a></li>)}</ul>}
                    {assistantResult.subFindings && assistantResult.subFindings.length > 0 && (
                      <div>
                        <h4>{t('Per-part findings', 'প্রতি অংশের ফলাফল')}</h4>
                        {assistantResult.subFindings.map((f) => (
                          <div className="finding" key={f.intent}>
                            <div className={'iconbox ' + (f.findingStatus === 'SUPPORTED' ? 'sage' : f.findingStatus === 'NEEDS_REVIEW' ? 'amber' : 'neutral')}>
                              {f.findingStatus === 'SUPPORTED' ? <CheckCircle2 size={18} /> : <AlertTriangle size={18} />}
                            </div>
                            <div>
                              <strong>{f.intent}</strong> — {f.findingStatus}
                              <p className="microcopy">
                                {f.engineStatus}
                                {f.evidenceIds.length ? ' · ' + f.evidenceIds.join(', ') : ''}
                                {f.note ? ' · ' + f.note : ''}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    {assistantResult.rejectedClaims && assistantResult.rejectedClaims.length > 0 && (
                      <p className="microcopy">
                        {t('Rejected by validation (content removed)', 'যাচাইয়ে বাদ')}:{' '}
                        {assistantResult.rejectedClaims.map((r) => r.reason).join(', ')}
                      </p>
                    )}
                    {assistantResult.mode === 'live' && assistantResult.claims.length > 0 && (
                      <div>
                        <h4>{t('Validated claims', 'যাচাইকৃত দাবি')}</h4>
                        {assistantResult.claims.map((c, i) => (
                          <div className="finding" key={i}>
                            <div className={'iconbox ' + (c.validation === 'valid' || assistantResult.mode === 'offline' ? 'sage' : 'amber')}>
                              {c.validation === 'valid' || assistantResult.mode === 'offline' ? <CheckCircle2 size={18} /> : <AlertTriangle size={18} />}
                            </div>
                            <div>
                              <strong>{c.text}</strong>
                              <p className="microcopy">
                                {c.evidenceIds.length ? c.evidenceIds.join(', ') : 'no citation'} · {c.validation || c.verdict}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    {assistantResult.clarificationQuestions.length > 0 && (
                      <div className="notice">
                        <Info size={16} />
                        <ul>
                          {assistantResult.clarificationQuestions.map((q, i) => (
                            <li key={i}>{q}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {assistantResult.evidence.length > 0 && (
                      <div>
                        <h4>{t('Evidence used', 'ব্যবহৃত প্রমাণ')}</h4>
                        {assistantResult.evidence.map((e) => (
                          <details key={e.evidenceId}>
                            <summary>
                              {e.evidenceId} · {e.clause} · {e.sourceId}
                              <ChevronDown size={13} />
                            </summary>
                            <p className="microcopy" style={{ whiteSpace: 'pre-wrap' }}>{e.passage}</p>
                          </details>
                        ))}
                      </div>
                    )}
                    {assistantResult.redactionCounts &&
                      Object.keys(assistantResult.redactionCounts).length > 0 && (
                        <p className="microcopy">
                          {t('Redacted before inference', 'মডেলে পাঠানোর আগে মুছে ফেলা হয়েছে')}:{' '}
                          {Object.entries(assistantResult.redactionCounts)
                            .map(([k, v]) => `${k} ×${v}`)
                            .join(', ')}
                        </p>
                      )}
                  </div>
                ) : (
                  <div className="empty-state">
                    <Sparkles size={30} />
                    <p>
                      {t(
                        'Ask in Bengali, English, or Romanized Bengali. The assistant retrieves official evidence first and answers only from it.',
                        'বাংলা, ইংরেজি বা রোমানাইজড বাংলায় জিজ্ঞাসা করুন। সহকারী প্রথমে সরকারি প্রমাণ খুঁজে শুধু সেই অনুযায়ী উত্তর দেয়।'
                      )}
                    </p>
                  </div>
                )}
              </section>
            </div>
          )}
          {route === '/requirement-checker' && (
            <div className="checker-layout">
              <section className="panel">
                <div className="panel-title">
                  <h3>{t('What were you asked to provide?', 'কী দিতে বলা হয়েছে?')}</h3>
                  <Badge>বাংলা / English</Badge>
                </div>
                <div className="form-content">
                  <label>
                    {t('Additional-document request', 'অতিরিক্ত কাগজপত্রের চাহিদা')}
                    <textarea
                      value={state.request}
                      maxLength={2000}
                      rows={5}
                      onChange={(e) => {
                        update({ request: e.target.value });
                        setDemandResult(null);
                        // A request EDIT invalidates any pending demand
                        // check and aborts its network call (v2.6.2,
                        // symmetric with the assistant question edit).
                        invalidateDemand();
                      }}
                      placeholder={t(
                        'For example: I was asked for a bank statement for my passport re-issue.',
                        'যেমন: পাসপোর্ট রি-ইস্যুর জন্য ব্যাংক স্ট্যাটমেন্ট চেয়েছে।'
                      )}
                    />
                  </label>
                  <div className="char-counter">
                    {state.request.length} / 2000
                  </div>
                  <div className="example-chips">
                    {(
                      [
                        ['Original GD for lost passport', 'হারানো পাসপোর্টের মূল জিডি'],
                        ['A bank statement', 'ব্যাংক স্ট্যাটমেন্ট'],
                        ['Marriage certificate', 'বিবাহ সনদ'],
                      ] as const
                    ).map(([en, bn]) => (
                      <button
                        key={en}
                        onClick={() => {
                          update({ request: t(en, bn) });
                          setDemandResult(null);
                        }}
                      >
                        {t(en, bn)}
                      </button>
                    ))}
                  </div>
                  <div className="notice">
                    <Info size={16} />
                    {t(
                      'Conditions come from your Requirements page. A request for a GD is conditional until you indicate the passport is lost.',
                      'শর্তগুলো প্রয়োজনীয় কাগজপত্র পৃষ্ঠা থেকে আসে। পাসপোর্ট হারিয়েছে না জানালে জিডির প্রয়োজন শর্তসাপেক্ষ।'
                    )}
                  </div>
                  <button className="button primary" disabled={!state.request.trim() || !!busy} onClick={runDemand}>
                    <Search size={17} />
                    {busy === 'check' ? t('Searching sources…', 'উৎস খোঁজা হচ্ছে…') : t('Check available guidance', 'প্রকাশিত তথ্য যাচাই করুন')}
                  </button>
                  <p className="microcopy">
                    {t('Keyword retrieval + deterministic checks. This checker does not call an LLM.', 'কীওয়ার্ড অনুসন্ধান ও নির্ধারিত নিয়ম। এই যাচাইয়ে LLM ব্যবহার হয় না।')}
                  </p>
                </div>
              </section>
              <section className="panel result-panel">
                {demandResult ? (
                  <>
                    <div className="panel-title">
                      <h3>{t('Evidence assessment', 'প্রমাণের মূল্যায়ন')}</h3>
                      <FileSearch size={21} />
                    </div>
                    <div className="form-content">
                      <div className={'assessment ' + (demandResult.status.startsWith('Supported') ? 'green-bg' : 'amber-bg')}>
                        <Info size={24} />
                        <h3>{demandResult.status}</h3>
                      </div>
                      <p>{demandResult.limitation}</p>
                      <h4>{t('Retrieved passages', 'পাওয়া তথ্য')}</h4>
                      {demandResult.matches.length ? (
                        demandResult.matches.map((m) => (
                          <div className="retrieved" key={m.id}>
                            <div>
                              <strong>{t(m.title, m.bn)}</strong>
                              <SourceLink id={m.source} />
                            </div>
                            <blockquote>{m.passage}</blockquote>
                            <small>
                              {m.id} · clause {m.clause} · {m.review}
                            </small>
                          </div>
                        ))
                      ) : (
                        <div className="notice">
                          {t(
                            'No relevant passage found in this collection. This is not proof that the request is invalid.',
                            'এই সীমিত সংগ্রহে প্রাসঙ্গিক তথ্য পাওয়া যায়নি। এটি চাহিদা অবৈধ হওয়ার প্রমাণ নয়।'
                          )}
                        </div>
                      )}
                      <h4>{t('A respectful next step', 'বিনয়ের সঙ্গে পরবর্তী ধাপ')}</h4>
                      <p>{demandResult.nextAction}</p>
                      <div className="button-row">
                        <button
                          className="button primary"
                          onClick={() => {
                            addEvent('Additional-document request', state.request);
                            go('/clarification');
                          }}
                        >
                          <MessageSquareText size={16} />
                          {t('Record & draft a letter', 'রেকর্ড ও খসড়া তৈরি')}
                        </button>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="empty tall">
                    <span className="empty-icon">
                      <ShieldCheck size={35} />
                    </span>
                    <h3>{t('Evidence before conclusions.', 'সিদ্ধান্তের আগে প্রমাণ।')}</h3>
                    <p>
                      {t(
                        'Your result will show what is supported, what is conditional, and where official clarification is needed.',
                        'কোন বিষয়ে তথ্য আছে, কোনটি শর্তসাপেক্ষ এবং কোথায় ব্যাখ্যা দরকার দেখুন।'
                      )}
                    </p>
                    <span className="tiny-label">SOURCE → PASSAGE → CONDITION → NEXT STEP</span>
                  </div>
                )}
              </section>
            </div>
          )}
          {route === '/journey' && (
            <>
              <div className="section-toolbar">
                <div className="inline-meta">
                  <Badge>
                    {state.events.length} {t('events', 'ঘটনা')}
                  </Badge>
                  <span>{t('Your record · not an official case tracker', 'আপনার রেকর্ড · সরকারি ট্র্যাকার নয়')}</span>
                </div>
                <div className="button-row">
                  <button
                    className="button secondary small"
                    onClick={() =>
                      saveFile(
                        'civicproof-timeline.json',
                        JSON.stringify(
                          {
                            disclaimer: 'Synthetic citizen-reported records. No authenticated government events.',
                            events: state.events,
                          },
                          null,
                          2
                        ),
                        'application/json'
                      )
                    }
                  >
                    <Download size={15} />
                    {t('Export timeline', 'রেকর্ড এক্সপোর্ট')}
                  </button>
                  <button className="button primary small" onClick={() => setShowEvent(!showEvent)}>
                    <Plus size={16} />
                    {t('Add an event', 'ঘটনা যোগ করুন')}
                  </button>
                </div>
              </div>
              {showEvent && (
                <section className="panel event-form">
                  <div className="panel-title">
                    <h3>{t('Record a service event', 'সেবার ঘটনা যোগ করুন')}</h3>
                    <button className="icon-button" onClick={() => setShowEvent(false)} aria-label="Close event form">
                      <X size={18} />
                    </button>
                  </div>
                  <form
                    className="form-content"
                    onSubmit={(e) => {
                      e.preventDefault();
                      addEvent(eventType, eventDesc, eventAttachment);
                      setEventDesc('');
                      setEventAttachment('');
                      setAttachmentName('');
                      setShowEvent(false);
                    }}
                  >
                    <div className="two-cols">
                      <label>
                        {t('Event type', 'ঘটনার ধরন')}
                        <select
                          aria-label={t('Event type', 'ঘটনার ধরন')}
                          value={eventType}
                          onChange={(e) => setEventType(e.target.value)}
                        >
                          {EVENT_CATEGORIES.map((v) => (
                            <option key={v} value={v}>
                              {t(v, EVENT_LABELS[v] || v)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        {t('Source label', 'উৎসের পরিচয়')}
                        <input disabled value={t('Citizen-reported · synthetic', 'নাগরিকের বর্ণনা · কাল্পনিক')} />
                      </label>
                    </div>
                    <label>
                      {t('What happened?', 'কী ঘটেছে?')}
                      <textarea
                        rows={3}
                        maxLength={1500}
                        required
                        value={eventDesc}
                        onChange={(e) => setEventDesc(e.target.value)}
                        placeholder={t('Describe a fictional service event.', 'কাল্পনিক ঘটনার বিবরণ দিন।')}
                      />
                    </label>
                    <label>
                      {t('Supporting note or receipt reference', 'সহায়ক নোট বা রশিদের রেফারেন্স')}
                      <input
                        maxLength={200}
                        value={eventAttachment}
                        onChange={(e) => setEventAttachment(e.target.value)}
                        placeholder="DEMO-RECEIPT-001"
                      />
                    </label>
                    <label className="attachment-input">
                      {t('Attach a synthetic text note (max 100 KB)', 'কাল্পনিক টেক্সট নোট যোগ করুন (সর্বোচ্চ ১০০ KB)')}
                      <input
                        type="file"
                        accept="text/plain"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          if (f.type !== 'text/plain' || f.size > 100000) {
                            setError('Use a synthetic TXT file below 100 KB.');
                            return;
                          }
                          const txt = await f.text();
                          if (!/synthetic/i.test(txt)) {
                            setError('The note must include a SYNTHETIC marker.');
                            return;
                          }
                          setEventAttachment(txt.slice(0, 3000));
                          setAttachmentName(f.name);
                        }}
                      />
                      {attachmentName && <small>{attachmentName}</small>}
                    </label>
                    <button className="button primary" type="submit">
                      <Plus size={16} />
                      {t('Save citizen-reported event', 'নিজস্ব বর্ণনার ঘটনা রাখুন')}
                    </button>
                  </form>
                </section>
              )}
              <section className="panel timeline-panel">
                <div className="panel-title">
                  <h3>{t('Your evidence trail', 'আপনার প্রমাণপঞ্জি')}</h3>
                  <Badge tone="green">
                    <LockKeyhole size={12} />
                    {t('This tab only', 'শুধু এই ট্যাব')}
                  </Badge>
                </div>
                {state.events.length ? (
                  <div className="timeline">
                    {state.events.map((e) => (
                      <article className="timeline-event" key={e.id}>
                        <span className="timeline-node">
                          <FileText size={16} />
                        </span>
                        <div className="event-body">
                          <div className="event-top">
                            <h3>{t(e.type, EVENT_LABELS[e.type] || e.type)}</h3>
                            <button
                              className="icon-button danger"
                              aria-label="Delete event"
                              onClick={() => update({ events: state.events.filter((v) => v.id !== e.id) })}
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                          <p>{e.description}</p>
                          {e.attachment && (
                            <details>
                              <summary>
                                <Files size={13} />
                                {t('Supporting note', 'সহায়ক নোট')}
                              </summary>
                              <pre className="ocr-text">{e.attachment}</pre>
                            </details>
                          )}
                          <div className="event-tags">
                            <Badge>{t('Citizen-reported · not authenticated', 'নাগরিকের বর্ণনা · প্রমাণিত নয়')}</Badge>
                            <time>
                              {new Date(e.at).toLocaleString(lang === 'bn' ? 'bn-BD' : 'en-GB', {
                                timeZone: 'Asia/Dhaka',
                              })}{' '}
                              · BD
                            </time>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="empty tall">
                    <span className="empty-icon">
                      <GitBranch size={33} />
                    </span>
                    <h3>{t('Every step deserves a record.', 'প্রতিটি ধাপের রেকর্ড থাকুক।')}</h3>
                    <p>
                      {t(
                        'Start with an application, a receipt, or a request. Each entry is labeled as your own report.',
                        'আবেদন, রশিদ বা চাহিদা দিয়ে শুরু করুন। প্রতিটি তথ্য আপনার দেওয়া বর্ণনা হিসেবে চিহ্নিত থাকবে।'
                      )}
                    </p>
                    <button className="button primary" onClick={() => setShowEvent(true)}>
                      <Plus size={16} />
                      {t('Record the first event', 'প্রথম ঘটনা যোগ করুন')}
                    </button>
                  </div>
                )}
              </section>
            </>
          )}
          {route === '/clarification' && (
            <div className="letter-layout">
              <section className="panel">
                <div className="panel-title">
                  <h3>{t('Draft details', 'খসড়ার তথ্য')}</h3>
                  <Badge>{t('Template-assisted', 'টেমপ্লেটভিত্তিক')}</Badge>
                </div>
                <div className="form-content">
                  <label>
                    {t('Fictional applicant name', 'কাল্পনিক আবেদনকারীর নাম')}
                    <input maxLength={120} value={letterName} onChange={(e) => setLetterName(e.target.value)} />
                  </label>
                  <label>
                    {t('Demo application reference', 'ডেমো আবেদন রেফারেন্স')}
                    <input maxLength={80} value={letterRef} onChange={(e) => setLetterRef(e.target.value)} />
                  </label>
                  <label>
                    {t('Reported request', 'চাহিদার বিবরণ')}
                    <textarea
                      rows={4}
                      maxLength={2000}
                      value={state.request}
                      onChange={(e) => update({ request: e.target.value })}
                      placeholder={t('Describe the extra document request.', 'অতিরিক্ত কাগজপত্রের চাহিদা লিখুন।')}
                    />
                  </label>
                  <label>
                    {t('Letter language', 'চিঠির ভাষা')}
                    <select
                      aria-label={t('Letter language', 'চিঠির ভাষা')}
                      value={letterLang}
                      onChange={(e) => setLetterLang(e.target.value as 'en' | 'bn')}
                    >
                      <option value="bn">বাংলা</option>
                      <option value="en">English</option>
                    </select>
                  </label>
                  <fieldset>
                    <legend>{t('Include source references', 'সূত্র সংযুক্ত করুন')}</legend>
                    {sources
                      .filter((s) => s.id !== 'SRC-05')
                      .map((s) => (
                        <label className="check-line" key={s.id}>
                          <input
                            type="checkbox"
                            checked={state.sourceIds.includes(s.id)}
                            onChange={(e) =>
                              update({
                                sourceIds: e.target.checked
                                  ? [...state.sourceIds, s.id]
                                  : state.sourceIds.filter((id) => id !== s.id),
                              })
                            }
                          />
                          <span>
                            {s.id} · {s.title}
                          </span>
                        </label>
                      ))}
                  </fieldset>
                  <button
                    className="button primary"
                    disabled={!letterName.trim() || !state.request.trim()}
                    onClick={() => {
                      update({
                        letter: makeLetter({
                          name: letterName,
                          reference: letterRef,
                          request: state.request,
                          language: letterLang,
                          sourceIds: state.sourceIds,
                        }),
                      });
                      setToast(t('Editable draft created. Nothing has been sent.', 'সম্পাদনাযোগ্য খসড়া তৈরি হয়েছে। কোথাও পাঠানো হয়নি।'));
                    }}
                  >
                    <FileText size={16} />
                    {t('Create editable draft', 'সম্পাদনাযোগ্য খসড়া তৈরি')}
                  </button>
                  <p className="microcopy">
                    {t(
                      'Deterministic bilingual template. No model inference or automatic submission.',
                      'দুই ভাষার নির্ধারিত টেমপ্লেট। LLM বা স্বয়ংক্রিয় জমা নেই।'
                    )}
                  </p>
                </div>
              </section>
              <section className="panel letter-preview">
                <div className="panel-title">
                  <h3>{t('Your clarification draft', 'আপনার ব্যাখ্যার খসড়া')}</h3>
                  <div className="button-row">
                    <button
                      className="icon-button"
                      aria-label="Copy draft"
                      disabled={!state.letter}
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(state.letter);
                          setToast(t('Draft copied', 'খসড়া কপি হয়েছে'));
                        } catch {
                          setError('Clipboard unavailable. Select and copy the draft text.');
                        }
                      }}
                    >
                      <Copy size={17} />
                    </button>
                    <button
                      className="icon-button"
                      aria-label="Download draft"
                      disabled={!state.letter}
                      onClick={() => saveFile('civicproof-clarification-draft.txt', state.letter)}
                    >
                      <Download size={17} />
                    </button>
                  </div>
                </div>
                {state.letter ? (
                  <textarea
                    className="letter-paper"
                    aria-label="Edit clarification draft"
                    value={state.letter}
                    onChange={(e) => update({ letter: e.target.value })}
                  />
                ) : (
                  <div className="empty tall">
                    <span className="empty-icon">
                      <Mail size={34} />
                    </span>
                    <h3>{t('A clear question opens a conversation.', 'স্পষ্ট প্রশ্নে আলোচনার শুরু।')}</h3>
                    <p>
                      {t(
                        'Add the reported request to create a respectful draft in Bangla or English. You can edit everything before use.',
                        'চাহিদার বিবরণ দিয়ে বাংলা বা ইংরেজিতে খসড়া তৈরি করুন। ব্যবহার করার আগে সম্পাদনা করুন।'
                      )}
                    </p>
                  </div>
                )}
                <div className="panel-footer">
                  <Info size={15} />
                  {t(
                    'Draft only. Review facts and the correct office before sending yourself.',
                    'শুধু খসড়া। তথ্য ও অফিস যাচাই করে নিজে পাঠাবেন।'
                  )}
                </div>
                <div className="official-channels">
                  <a href="https://www.epassport.gov.bd/" target="_blank" rel="noreferrer">
                    Official e-Passport portal
                    <ArrowUpRight size={12} />
                  </a>
                  <a href="https://www.grs.gov.bd/" target="_blank" rel="noreferrer">
                    GRS guidance & exclusions
                    <ArrowUpRight size={12} />
                  </a>
                  <p>Review the official channel’s scope before using it. CivicProof does not submit requests.</p>
                </div>
              </section>
            </div>
          )}
          {route === '/sources' && (
            <>
              <div className="section-toolbar">
                <div className="inline-meta">
                  <Badge tone="green">
                    {registry.registered} {t('registry entries', 'উৎসের তথ্য')}
                  </Badge>
                  <span>
                    {t('Snapshot range: ', 'তথ্য সংগ্রহ: ') +
                      new Date('2026-11-15').toLocaleDateString(lang === 'bn' ? 'bn-BD' : 'en-GB', {
                        day: 'numeric',
                        month: 'long',
                        year: 'numeric',
                      }) +
                      t(' – ', ' – ') +
                      new Date('2026-12-10').toLocaleDateString(lang === 'bn' ? 'bn-BD' : 'en-GB', {
                        day: 'numeric',
                        month: 'long',
                        year: 'numeric',
                      }) +
                      t(' (per-source date below)', ' (প্রতিটি উৎসের নিজস্ব তারিখ নিচে)')}
                  </span>
                </div>
                <label className="search-box">
                  <Search size={16} />
                  <input
                    aria-label="Search source registry"
                    placeholder={t('Search sources…', 'উৎস খুঁজুন…')}
                    value={sourceSearch}
                    onChange={(e) => setSourceSearch(e.target.value)}
                  />
                </label>
              </div>
              <div className="registry-stats" role="list" aria-label={t('Source registry statistics', 'উৎস রেজিস্ট্রির পরিসংখ্যান')}>
                <div className="registry-stat" role="listitem">
                  <strong>{registry.registered}</strong>
                  <span>{t('registered sources', 'নিবন্ধিত উৎস')}</span>
                </div>
                <div className="registry-stat" role="listitem">
                  <strong>{registry.retrieved}</strong>
                  <span>{t('retrieved with content', 'বিষয়বস্তুসহ প্রাপ্ত')}</span>
                </div>
                <div className="registry-stat" role="listitem">
                  <strong>{registry.withEvidencePassages}</strong>
                  <span>{t('with rule-linked passages', 'নিয়ম-সংযুক্ত অংশ')}</span>
                </div>
                <div className="registry-stat" role="listitem">
                  <strong>{registry.discoveryOnly}</strong>
                  <span>{t('discovery-only (not evidence)', 'শুধু আবিষ্কার-সূচক (প্রমাণ নয়)')}</span>
                </div>
                <div className="registry-stat" role="listitem">
                  <strong>
                    {registry.specialistReviewed}/{registry.evidenceRecords}
                  </strong>
                  <span>{t('specialist-reviewed clause records', 'বিশেষজ্ঞ-পর্যালোচিত দফা')}</span>
                </div>
                <div className="registry-stat" role="listitem">
                  <strong>{registry.rules}</strong>
                  <span>{t('draft rule mappings', 'খসড়া নিয়ম-মিলন')}</span>
                </div>
              </div>
              <div className="notice amber">
                <Info size={18} />
                {t(
                  'Registry records are not government endorsements. Some pages were available only through indexed passages; five were unreachable from the retrieval environment. Specialist review and ongoing source monitoring are pending. A missing publication date means the date was not verified — never that a source is unpublished.',
                  'উৎসের তালিকা সরকারি অনুমোদন নয়। কিছু তথ্য সার্চ ইনডেক্স থেকে পাওয়া; পাঁচটি উৎস সংগ্রহ-পরিবেশ থেকে পাওয়া যায়নি। বিশেষজ্ঞ যাচাই এবং নিয়মিত হালনাগাদ বাকি। প্রকাশের তারিখ অনুপস্থিত মানে তারিখটি যাচাই হয়নি — উৎসটি অপ্রকাশিত নয়।'
                )}
              </div>
              <div className="source-grid">
                {sources
                  .filter((s) => normalize(s.title + ' ' + s.id + ' ' + s.authority).includes(normalize(sourceSearch)))
                  .map((s) => (
                    <section className="panel source-card" key={s.id}>
                      <div className="panel-title">
                        <div className="iconbox sage">
                          <BookOpen size={20} />
                        </div>
                        <Badge>{s.id}</Badge>
                      </div>
                      <div className="form-content">
                        <h3>{s.title}</h3>
                        <p>{s.authority}</p>
                        <dl>
                          <div>
                            <dt>{t('Publication date', 'প্রকাশের তারিখ')}</dt>
                            <dd>
                              {s.published ||
                                t('Publication date not verified', 'প্রকাশের তারিখ যাচাই হয়নি')}
                            </dd>
                          </div>
                          <div>
                            <dt>{t('Last update', 'সর্বশেষ হালনাগাদ')}</dt>
                            <dd>{s.lastUpdate || t('Not verified', 'যাচাই হয়নি')}</dd>
                          </div>
                          <div>
                            <dt>{t('Jurisdiction', 'এখতিয়ার')}</dt>
                            <dd>{s.jurisdiction}</dd>
                          </div>
                          <div>
                            <dt>{t('Retrieved', 'সংগৃহীত')}</dt>
                            <dd>{s.retrievedAt}</dd>
                          </div>
                          <div>
                            <dt>Version</dt>
                            <dd>{s.sourceVersion}</dd>
                          </div>
                        </dl>
                        <Badge tone={s.id === 'SRC-05' ? 'warning' : 'neutral'}>{s.status}</Badge>
                        <p className="microcopy">
                          {s.access}
                          <br />
                          {s.scope}
                        </p>
                        <a className="text-button" href={s.url} target="_blank" rel="noreferrer">
                          {t('Read official source', 'সরকারি উৎস দেখুন')}
                          <ArrowUpRight size={15} />
                        </a>
                        {rules.filter((r) => r.source === s.id).length > 0 && (
                          <details>
                            <summary>
                              {rules.filter((r) => r.source === s.id).length}{' '}
                              {t('linked passages', 'সংযুক্ত বক্তব্য')}
                              <ChevronDown size={13} />
                            </summary>
                            {rules
                              .filter((r) => r.source === s.id)
                              .map((r) => (
                                <div className="source-passage" key={r.id}>
                                  <strong>
                                    {r.id} · {r.title}
                                  </strong>
                                  <blockquote>{r.passage}</blockquote>
                                  <small>
                                    Clause {r.clause} · {r.review}
                                  </small>
                                </div>
                              ))}
                          </details>
                        )}
                      </div>
                    </section>
                  ))}
                {!sources.some((s) =>
                  normalize(s.title + ' ' + s.id + ' ' + s.authority).includes(normalize(sourceSearch))
                ) && (
                  <div className="empty">
                    <Search size={28} />
                    <p>{t('No sources match this search.', 'এই অনুসন্ধানে উৎস পাওয়া যায়নি।')}</p>
                  </div>
                )}
              </div>
            </>
          )}
          {route === '/docs' && (
            <>
              <div className="section-toolbar">
                <div className="inline-meta">
                  <Badge tone="green">{releaseLabel()}</Badge>
                  <span>{t('Team AGI · CivicSphere AI', 'টিম AGI · CivicSphere AI')}</span>
                </div>
                <a className="button secondary small" href="/reports/CivicProof_Submission_Package.zip" download>
                  <Download size={15} />
                  {t('Submission package', 'জমা দেওয়ার প্যাকেজ')}
                </a>
              </div>
              <div className="docs-layout">
                <nav className="docs-nav">
                  {(
                    [
                      ['summary', 'Overview'],
                      ['architecture', 'Architecture'],
                      ['ai', 'AI & retrieval'],
                      ['evaluation', 'Evaluation'],
                      ['privacy', 'Privacy & security'],
                      ['demo', 'Judge walkthrough'],
                      ['roadmap', 'Status & roadmap'],
                    ] as const
                  ).map(([id, label]) => (
                    <a key={id} href={'#' + id}>
                      {label}
                      <ChevronRight size={13} />
                    </a>
                  ))}
                </nav>
                <div className="docs-content">
                  <section className="panel doc-section" id="summary">
                    <Badge tone="green">Implemented</Badge>
                    <h2>Citizen Service Evidence &amp; Accountability Platform</h2>
                    <p>
                      CivicProof AI helps people prepare for Bangladesh e-Passport re-issue, compare fictional document
                      fields, inspect official-source passages, and organize their service journey. It complements the
                      e-Passport portal and GRS. It has no government integration or authority.
                    </p>
                    <div className="docs-principles">
                      <div>
                        <ShieldCheck size={23} />
                        <h4>Evidence first</h4>
                        <p>Sources, versions, passages, and conditions remain inspectable.</p>
                      </div>
                      <div>
                        <Eye size={23} />
                        <h4>Citizen confirmation</h4>
                        <p>Extracted fields never become confirmed without user review.</p>
                      </div>
                      <div>
                        <LockKeyhole size={23} />
                        <h4>Synthetic by default</h4>
                        <p>No real identity documents in this demonstration.</p>
                      </div>
                    </div>
                    <p>
                      Design inspiration: preparation checklists (UK Check and Send), case histories (USCIS), provenance
                      (Estonia), clarification pathways (Your Europe / SOLVIT), executable conditions (Australian Rules
                      as Code), and the distinction between uploaded and authenticated documents (DigiLocker). These
                      are conceptual inspirations, not integrations or equivalence claims.
                    </p>
                    <div className="button-row">
                      <a className="text-button" href="/reports/RESEARCH.md" download>
                        Research references
                        <Download size={14} />
                      </a>
                      <a className="text-button" href="/reports/DESIGN_SYSTEM.md" download>
                        Design system
                        <Download size={14} />
                      </a>
                      <a
                        className="text-button"
                        href="/reports/screenshots/desktop-overview.jpg"
                        target="_blank"
                        rel="noreferrer"
                      >
                        Actual interface screenshot
                        <ArrowUpRight size={14} />
                      </a>
                    </div>
                    <div className="button-row">
                      <Link className="text-button" href="/evaluation">
                        Judge evaluation results
                        <ArrowUpRight size={14} />
                      </Link>
                      <Link className="text-button" href="/architecture">
                        System architecture
                        <ArrowUpRight size={14} />
                      </Link>
                      <Link className="text-button" href="/security">
                        Security &amp; responsible AI
                        <ArrowUpRight size={14} />
                      </Link>
                    </div>
                  </section>
                  <section className="panel doc-section" id="architecture">
                    <Badge tone="green">Implemented</Badge>
                    <h2>Architecture &amp; data lifecycle</h2>
                    <div className="architecture">
                      <div>
                        <Files size={20} />
                        <strong>Synthetic file</strong>
                        <small>Browser only</small>
                      </div>
                      <ArrowRight size={16} />
                      <div>
                        <ScanLine size={20} />
                        <strong>Extract &amp; confirm</strong>
                        <small>Tesseract / PDF.js</small>
                      </div>
                      <ArrowRight size={16} />
                      <div>
                        <ListChecks size={20} />
                        <strong>Evidence engine</strong>
                        <small>Rules + retrieval</small>
                      </div>
                      <ArrowRight size={16} />
                      <div>
                        <GitBranch size={20} />
                        <strong>Citizen action</strong>
                        <small>Timeline / draft</small>
                      </div>
                    </div>
                    <p>
                      Next.js 16 with React 19 and TypeScript. This repository targets Vercel; the original Vinext /
                      Cloudflare build remains an optional separate deployment path. The evidence endpoint serves a
                      versioned source registry and deterministic evaluation. Browser sessionStorage holds only the
                      fictional working case. Case state expires when the tab session ends; browser restore behavior
                      can preserve a session. The explicit session clear action in Settings removes the working
                      case; raw extraction text is never written to storage.
                    </p>
                    <p>
                      Original file → local OCR or PDF text extraction → editable fields → explicit confirmation →
                      conservative comparison → source-linked finding → optional timeline record → editable
                      clarification draft. File bytes and OCR text are not sent to the application backend. The
                      request checker sends the fictional request text and selected conditions to the same-origin API;
                      the API does not persist them. OCR libraries and language models download from external CDNs.
                    </p>
                    <p>
                      Source → version → candidate rule → confirmed field → finding → explanation → citizen action. The
                      reviewed-rule stage remains pending specialist review. No PostgreSQL, pgvector, D1, or R2
                      production data store is connected. A proposed SQL migration is included for future deployment.
                    </p>
                  </section>
                  <section className="panel doc-section" id="ai">
                    <Badge tone="warning">Limited integration</Badge>
                    <h2>AI inventory, retrieval &amp; prompts</h2>
                    <p>
                      Every row below is generated from the centralized capability registry
                      (<code>lib/civic/capabilities/registry.mjs</code>) — the same source of truth the judge portal
                      and submission documents use. Implementation status, local tests, deployment configuration and
                      runtime verification are reported as SEPARATE facts; no single global “implemented” badge exists.
                    </p>
                    <table>
                      <thead>
                        <tr>
                          <th>Capability</th>
                          <th>Actual technique</th>
                          <th>Implementation</th>
                          <th>Runtime verification</th>
                        </tr>
                      </thead>
                      <tbody>
                        {capabilityMatrix().capabilities.map((c) => (
                          <tr key={c.id}>
                            <td>{c.title}</td>
                            <td>{c.algorithm}</td>
                            <td>
                              {c.implementation === 'implemented'
                                ? c.localTested ? 'Implemented · locally tested' : 'Implemented'
                                : 'Planned — not implemented'}
                            </td>
                            <td>
                              {c.runtime === 'runtime-verified'
                                ? `Verified ${c.verifiedAt} (${c.verifiedEnv})`
                                : c.runtime === 'local-verification-only'
                                  ? 'Local verification only — not deployed'
                                  : c.runtime === 'not-configured'
                                    ? 'Not configured on this deployment'
                                    : 'Unverified'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <p>
                      Known limitations are carried per capability and never dropped for marketing. BM25 and
                      hashed-vector RRF retrieval are implemented and measured; neural embeddings are NOT implemented
                      and never claimed. LLM integration code exists and was live-verified once on the sandbox
                      provider; production availability depends on runtime credentials. Presidio local tests are not
                      production deployment. PostgreSQL RLS tests use an auth shim, not hosted Supabase. Voice
                      integration is not proof of Bengali speech accuracy.
                    </p>
                    <p>
                      The prompt registry includes future source-grounded extraction and explanation contracts with
                      version identifiers and draft status. They are not presented as deployed LLM integrations. The
                      development assistant authored the source and tests; there is no autonomous legal-rule approval.
                    </p>
                  </section>
                  <section className="panel doc-section" id="evaluation">
                    <Badge tone={evalReport ? 'green' : 'neutral'}>{evalReport ? 'Tested' : 'Report loading'}</Badge>
                    <h2>Reproducible synthetic evaluation</h2>
                    {evalReport ? (
                      <>
                        <div className="evaluation-stats">
                          <div>
                            <strong>
                              {evalReport.passed}/{evalReport.total}
                            </strong>
                            <span>Synthetic benchmark assertions</span>
                          </div>
                          <div>
                            <strong>{evalReport.metrics.mismatchPrecision}</strong>
                            <span>Mismatch precision</span>
                          </div>
                          <div>
                            <strong>{evalReport.metrics.mismatchRecall}</strong>
                            <span>Mismatch recall</span>
                          </div>
                          <div>
                            <strong>{evalReport.metrics.abstentionRate}</strong>
                            <span>Unknown-request abstention</span>
                          </div>
                        </div>
                        <p>
                          Run: <code>node tests/evaluate.mjs</code>. Date: {evalReport.runDate}. Labels are
                          developer-generated; this is not external legal or OCR validation. This benchmark covers
                          field consistency, conditional mappings, unknown requests, and noisy text parsing.
                          Raw-image OCR accuracy and language-specific OCR quality are not measured by these cases.
                        </p>
                        <a className="text-button" href="/reports/evaluation.json" download>
                          Download actual results
                          <Download size={14} />
                        </a>
                      </>
                    ) : (
                      <p>No evaluation metrics are shown until the generated report is available.</p>
                    )}
                    <p>
                      Known retrieval limitation: keyword overlap is insufficient to establish that a complex or
                      compound request is fully supported. All results are provisional preparation guidance. The
                      baseline compares exact case-sensitive strings; normalized comparison handles spacing, case, and
                      Bangla digits without fuzzy identity matching.
                    </p>
                  </section>
                  <section className="panel doc-section" id="privacy">
                    <Badge tone="green">Implemented</Badge>
                    <h2>Privacy, safety &amp; review boundaries</h2>
                    <ul>
                      <li>
                        Watermarked synthetic-only file extraction; MIME, signature, file size, text-length and
                        page-count checks.
                      </li>
                      <li>No government impersonation, complaint submission, identity authentication, or legal eligibility decisions.</li>
                      <li>React text escaping; document content is treated as data. No instructions in documents are executed.</li>
                      <li>Application records remain in this tab. Export and explicit deletion are available in Settings.</li>
                      <li>Public administrative editing is disabled. Registry changes require source-code access.</li>
                      <li>
                        Only request text and selected circumstances reach the request-checker API. Application code
                        does not log request bodies. Hosting infrastructure may retain operational logs.
                      </li>
                      <li>
                        The canonical deployment is a public Vercel site with no user accounts or private-audience
                        gate; the original Sites deployment remains a separate, non-canonical alternative. This
                        build does not claim privacy-law certification. There is no application-level distributed
                        rate limiter yet.
                      </li>
                    </ul>
                  </section>
                  <section className="panel doc-section" id="demo">
                    <Badge tone="green">Implemented</Badge>
                    <h2>Three judge-facing scenarios</h2>
                    <ol>
                      <li>
                        <strong>Document discrepancy:</strong> press “Launch guided demo” on the dashboard. Confirm
                        “Amina Rahman” vs “Amina Rahaman”; inspect original and normalized values. Save the finding.
                      </li>
                      <li>
                        <strong>Conditional requirement:</strong> set “Passport lost or stolen” in Requirements. R13
                        becomes applicable. Mark the fictional GD ready and inspect clause 16.
                      </li>
                      <li>
                        <strong>Unverified additional demand:</strong> check “A bank statement.” Inspect the
                        abstention, record the citizen-reported event, and generate an editable clarification letter.
                      </li>
                    </ol>
                    <div className="button-row">
                      <button className="button primary small" onClick={startDemo}>
                        Run scenario 1
                        <ArrowRight size={14} />
                      </button>
                      <a className="button secondary small" href="/reports/VIDEO_SCRIPT.md" download>
                        175-second video script
                        <Download size={14} />
                      </a>
                    </div>
                  </section>
                  <section className="panel doc-section" id="roadmap">
                    <Badge>Implementation status</Badge>
                    <h2>What is ready, and what remains</h2>
                    <table>
                      <thead>
                        <tr>
                          <th>Capability</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td>Citizen views, bilingual UI, synthetic fixtures, comparison</td>
                          <td>Implemented</td>
                        </tr>
                        <tr>
                          <td>Hybrid evidence retrieval (BM25 + hashed lexical vectors + RRF), conditional rules, clarification letters, session timeline</td>
                          <td>Implemented · tested locally</td>
                        </tr>
                        <tr>
                          <td>Private case accounts and PostgreSQL human-review workflow</td>
                          <td>
                            Implemented and tested locally (RLS grants verified on a local PostgreSQL instance); the
                            hosted review requires separate deployment, migration and authorization verification. Check{' '}
                            <a href="/api/readiness" target="_blank" rel="noreferrer">current readiness</a> before demonstrating it.
                          </td>
                        </tr>
                        <tr>
                          <td>Specialist legal-rule review and current circular ingestion</td>
                          <td>Pending</td>
                        </tr>
                        <tr>
                          <td>LLM generation (gated, evidence-bound)</td>
                          <td>Implemented · verified once on the sandbox provider; production availability depends on runtime credentials</td>
                        </tr>
                        <tr>
                          <td>Voice input (microphone → editable transcript)</td>
                          <td>Implemented · English verified on the sandbox provider only; not configured on this deployment, so the microphone is clearly disabled (typed Bengali/English/Banglish remain fully available)</td>
                        </tr>
                        <tr>
                          <td>Neural embeddings and authenticated source monitoring</td>
                          <td>Planned — never claimed as implemented</td>
                        </tr>
                        <tr>
                          <td>GitHub publication</td>
                          <td>
                            <a href={REPOSITORY_URL} target="_blank" rel="noreferrer">
                              Published — {REPOSITORY_URL.replace('https://', '')} (source of truth)
                            </a>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                    <p>
                      Team: AGI. Project lead: Adil. Competition: International AI Builders Congress 2026 · CivicSphere
                      AI · Transparent Government. Competition deliverable status (video
                      recording, upload, deadlines) is tracked in the team submission checklist rather than asserted
                      here — see SUBMISSION.md for the honest current state.
                    </p>
                    <a className="text-button" href="/reports/SUBMISSION.md" download>
                      Submission evidence
                      <Download size={14} />
                    </a>
                  </section>
                </div>
              </div>
            </>
          )}
          {route === '/evaluation' && <EvaluationPortal />}
          {route === '/architecture' && <ArchitecturePortal />}
          {route === '/security' && <SecurityPortal />}
          {route === '/settings' && (
            <div className="settings-grid">
              <section className="panel">
                <div className="panel-title">
                  <h3>{t('Preferences', 'পছন্দসমূহ')}</h3>
                  <Settings size={20} />
                </div>
                <div className="form-content">
                  <label>
                    {t('Interface language', 'ইন্টারফেসের ভাষা')}
                    <select
                      aria-label={t('Interface language', 'ইন্টারফেসের ভাষা')}
                      value={lang}
                      onChange={(e) => chooseLanguage(e.target.value as 'en' | 'bn')}
                    >
                      <option value="bn">বাংলা</option>
                      <option value="en">English</option>
                    </select>
                  </label>
                  <div className="notice">
                    <LockKeyhole size={18} />
                    {t(
                      'Case records use sessionStorage in this browser tab. Only language preference uses localStorage. Closing the tab usually ends the case session, but browser session restore may preserve it. Explicit deletion is available below.',
                      'এই ট্যাবে sessionStorage-এ কাল্পনিক তথ্য থাকে। শুধু ভাষার পছন্দ localStorage-এ থাকে। ব্রাউজারের সেশন রিস্টোরে তথ্য ফিরতে পারে। নিচে সব মুছতে পারেন।'
                    )}
                  </div>
                  <h4>{t('Data export', 'তথ্য এক্সপোর্ট')}</h4>
                  <p>{t('Download your fictional fields, checklist, events, and draft as JSON.', 'কাল্পনিক তথ্য, তালিকা, ঘটনা ও খসড়া JSON হিসেবে নিন।')}</p>
                  <button
                    className="button secondary"
                    onClick={() => {
                      const exported: Partial<State> = { ...state };
                      // Raw extraction text is excluded from exports (data minimization).
                      delete exported.rawTexts;
                      saveFile(
                        'civicproof-demo-records.json',
                        JSON.stringify({ version: VERSION, synthetic: true, ...exported }, null, 2),
                        'application/json'
                      );
                    }}
                  >
                    <Download size={16} />
                    {t('Export demo records', 'ডেমোর তথ্য এক্সপোর্ট')}
                  </button>
                </div>
              </section>
              <section className="panel">
                <div className="panel-title">
                  <h3>{t('Privacy controls', 'গোপনীয়তার নিয়ন্ত্রণ')}</h3>
                  <Shield size={20} />
                </div>
                <div className="form-content">
                  <h4>{t('Clear this tab’s session data', 'এই ট্যাবের সেশনের তথ্য মুছুন')}</h4>
                  <p>
                    {t(
                      'Removes the fictional fields, checklist selections, timeline events, question, answer and the saved draft — including the editable letter name and reference — from this browser tab, and stops every pending operation. The public demo keeps no administrative case records or audit history on any server. Note the distinction: a case submitted through the separate hosted human-review workflow would be an administrative record with an immutable audit trail that this button neither can nor should delete. Downloaded exports are separate files.',
                      'এই ব্রাউজার ট্যাব থেকে কাল্পনিক তথ্য, তালিকা, ঘটনা, প্রশ্ন-উত্তর ও খসড়া — সহ সম্পাদনযোগ্য চিঠির নাম ও রেফারেন্স — মুছে যাবে, আর চলমান সব কাজ বন্ধ হবে। এই প্রকাশ্য ডেমোতে কোনো সার্ভারে প্রশাসনিক কেস রেকর্ড বা অডিট ইতিহাস নেই। পার্থক্যটি লক্ষ করুন: আলাদা হোস্টেড রিভিউ ব্যবস্থায় জমা দেওয়া কেস হবে অপরিবর্তনীয় অডিট ইতিহাসসহ প্রশাসনিক রেকর্ড — যা এই বাটন দিয়ে মোছার কথাও নয়। ডাউনলোড করা ফাইল আলাদা।'
                    )}
                  </p>
                  {resetOpen ? (
                    <div className="delete-confirm">
                      <p>{t('Clear this tab’s records now?', 'এই ট্যাবের সব তথ্য এখন মুছবেন?')}</p>
                      <div className="button-row">
                        <button
                          className="button danger-button"
                          onClick={() => {
                            // Invalidate every in-flight operation so stale
                            // responses can never restore cleared data — the
                            // generations are module-level, so even callbacks
                            // held by outdated component instances are dead.
                            invalidateWorkspaceOperations();
                            setState({ ...initial, context: { ...ORDINARY_USER_CONTEXT } });
                            setTexts({ nid: '', passport: '' });
                            setTextOrigin({ nid: '', passport: '' });
                            setDocMeta({ nid: null, passport: null });
                            setRevealNumber(null);
                            setDemandResult(null);
                            // Sensitive working state resets explicitly too —
                            // the typed question and any pending answer never
                            // survive a session clear, in this instance or in
                            // the relay.
                            setAssistantQ('');
                            setAssistantResult(null);
                            setDemoStep(0);
                            // Letter identity resets to the demo defaults too —
                            // the editable name/reference are sensitive working
                            // state and must not survive a session clear.
                            setLetterName('Amina Rahman');
                            setLetterRef('DEMO-CASE-001');
                            setLetterLang('bn');
                            setResetOpen(false);
                            clearWorkspaceSnapshot();
                            try { sessionStorage.removeItem('civicproof-v2'); } catch { /* storage unavailable */ }
                            void terminateOcr();
                            setToast(t('Session data cleared from this tab.', 'এই ট্যাবের সেশনের তথ্য মুছে গেছে।'));
                          }}
                        >
                          {' '}
                          {t('Clear records', 'তথ্য মুছুন')}
                        </button>
                        <button className="button secondary" onClick={() => setResetOpen(false)}>
                          {t('Cancel', 'বাতিল')}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button className="button danger-button" onClick={() => setResetOpen(true)}>
                      <Trash2 size={16} />
                      {t('Clear session data', 'সেশনের তথ্য মুছুন')}
                    </button>
                  )}
                  <hr />
                  <Badge>{t('Administrative editing disabled', 'প্রশাসনিক সম্পাদনা বন্ধ')}</Badge>
                  <p className="microcopy">
                    {t(
                      'Source and rule changes require reviewed code changes. No public rule editor is exposed; separate administrative and reviewer routes require authorized accounts.',
                      'উৎস ও নিয়ম পরিবর্তনে কোড পর্যালোচনা প্রয়োজন। কোনো উন্মুক্ত সম্পাদনা, প্রশাসনিক পথ বা প্রমাণীকরণ নেই।'
                    )}
                  </p>
                </div>
              </section>
            </div>
          )}
          {route === '/services' && (
            <div className="source-grid">
              <section className="panel service-card">
                <div className="form-content">
                  <div className="iconbox sage">
                    <BookOpen size={27} />
                  </div>
                  <Badge tone="green">{t('Available · synthetic demo', 'চালু · কাল্পনিক ডেমো')}</Badge>
                  <h2>{t('Bangladesh e-Passport re-issue', 'বাংলাদেশ ই-পাসপোর্ট রি-ইস্যু')}</h2>
                  <p>
                    {t(
                      'Document preparation, conditional requirements, request clarification, and evidence organization. Independent support with source-linked guidance.',
                      'কাগজপত্র প্রস্তুতি, শর্তসাপেক্ষ প্রয়োজন, ব্যাখ্যা এবং প্রমাণ গুছিয়ে রাখার স্বাধীন সহায়তা।'
                    )}
                  </p>
                  <button className="button primary" onClick={() => go('/document-check')}>
                    {t('Open service workspace', 'সেবার কাজ শুরু')}
                    <ArrowRight size={16} />
                  </button>
                  <a href="https://www.epassport.gov.bd/" target="_blank" rel="noreferrer" className="text-button">
                    {t('Official e-Passport portal', 'সরকারি ই-পাসপোর্ট পোর্টাল')}
                    <ArrowUpRight size={15} />
                  </a>
                </div>
              </section>
              {(
                [
                  ['Birth registration', 'জন্মনিবন্ধন'],
                  ['Land services', 'ভূমি সেবা'],
                ] as const
              ).map(([en, bn]) => (
                <section className="panel service-card planned" key={en}>
                  <div className="form-content">
                    <div className="iconbox">
                      <Layers size={27} />
                    </div>
                    <Badge>{t('Planned · not operational', 'পরিকল্পনাধীন · চালু নয়')}</Badge>
                    <h2>{t(en, bn)}</h2>
                    <p>
                      {t(
                        'No requirements or application workflows are available for this service.',
                        'এই সেবার তালিকা বা কার্যক্রম এখন নেই।'
                      )}
                    </p>
                  </div>
                </section>
              ))}
            </div>
          )}
          <footer className="footer">
            <span>
              <ShieldCheck size={15} />
              <strong>CivicProof AI</strong>
              <i /> {t('Independent by design. Evidence at every step.', 'স্বাধীন উদ্যোগ। প্রতিটি ধাপে প্রমাণ।')}
            </span>
            <p>
              {t(
                'Not affiliated with or endorsed by the Government of Bangladesh. Preparation guidance, not legal advice or an official decision.',
                'বাংলাদেশ সরকারের অংশ বা অনুমোদিত প্রতিষ্ঠান নয়। প্রস্তুতির সহায়তা, আইনি পরামর্শ বা সরকারি সিদ্ধান্ত নয়।'
              )}
            </p>
            <small className="release-meta">
              Release {releaseLabel()} ·{' '}
              <a href={sourceTreeUrl()} target="_blank" rel="noreferrer">
                GitHub source of truth
              </a>{' '}
              ·{' '}
              <a href={CANONICAL_URL} target="_blank" rel="noreferrer">
                canonical deployment
              </a>
            </small>
          </footer>
        </main>
      </div>
      {toast && (
        <div className="toast" role="status">
          <CheckCircle2 size={18} />
          {toast}
          <button className="icon-button" onClick={() => setToast('')} aria-label="Dismiss notification">
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
function Stat({ icon: Icon, value, label, foot }: { icon: IconComponent; value: string; label: string; foot: string }) {
  return (
    <div className="stat">
      <div className="stat-top">
        <span className="stat-icon">
          <Icon size={19} />
        </span>
        <ArrowUpRight size={15} />
      </div>
      <div className="stat-number">{value}</div>
      <h4>{label}</h4>
      <p>{foot}</p>
    </div>
  );
}
function MoreDots() {
  return <span className="more-dots">•••</span>;
}
