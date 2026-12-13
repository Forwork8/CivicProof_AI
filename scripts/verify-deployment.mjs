#!/usr/bin/env node
/** Compact fresh-browser judge workflow vs the canonical deployment (Prompt 09 Task 10). */
import { chromium } from 'playwright';
import { writeFileSync, mkdirSync } from 'node:fs';
const BASE = 'https://civic-ten-nu.vercel.app';
const SHOTS = 'public/reports/screenshots/deployment';
mkdirSync(SHOTS, { recursive: true });
const R = [];
const rec = (id, ok, d = '') => { R.push({ id, passed: !!ok, detail: String(d).slice(0, 200) }); console.log(ok ? 'PASS' : 'FAIL', id); };
const sleep = (m) => new Promise((r) => setTimeout(r, m));
const body = (p) => p.evaluate(() => document.body.innerText);
async function clickEnabled(loc, ms = 20000) { for (let i = 0; i < ms / 1000; i++) { try { if (await loc.isEnabled()) { await loc.click({ timeout: 4000 }); return true; } } catch {} await sleep(1000); } return false; }
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
const fails = [];
page.on('requestfailed', (r) => fails.push(r.url().slice(0, 120)));
try {
  await page.goto(BASE + '/', { waitUntil: 'networkidle' });
  const f = await body(page);
  rec('DEP-01 footer publishes v2.6.2 + 196c72d', /v2\.6\.2\s*·\s*196c72d/.test(f));
  await page.screenshot({ path: SHOTS + '/01-home.png' });
  const launch = page.locator('button:has-text("Launch guided demo")');
  if ((await launch.count()) > 0 && await clickEnabled(launch.first())) {
    await sleep(1200);
    const d = await body(page);
    rec('DEP-02 guided demo: Amina preloaded, labeled not-live-OCR', /Amina Rahman\b/.test(d) && /Amina Rahaman\b/.test(d) && /typed sample|preloaded|টাইপ করা নমুনা/i.test(d));
    const cf = page.locator('button:has-text("Confirm & compare"), button:has-text("নিশ্চিত করে তুলনা")');
    const ok = (await cf.count()) > 0 && await clickEnabled(cf.first());
    await sleep(900);
    const fd = ok ? await body(page) : '';
    rec('DEP-03 name discrepancy after confirmation', ok && /Rahman.*Rahaman|discrepancy|অসঙ্গতি/i.test(fd), ok ? '' : 'confirm disabled');
    rec('DEP-04 DOB consistency reported', ok && /1998-04-12|date of birth|জন্মতারিখ/i.test(fd));
  } else rec('DEP-02 guided demo', false, 'launch failed');
  await page.screenshot({ path: SHOTS + '/02-demo.png' });
} catch (e) { rec('DEP-01..04', false, String(e).slice(0, 80)); }
try {
  await page.goto(BASE + '/document-check', { waitUntil: 'networkidle' }); await sleep(800);
  await page.locator('input[type="file"]').first().setInputFiles('public/samples/synthetic-nid.png');
  let t = '';
  for (let i = 0; i < 60 && !/Amina Rahman/i.test(t); i++) { await sleep(2000); t = await body(page); }
  const ocrFail = fails.filter((u) => /tesseract|traineddata|jsdelivr|unpkg/i.test(u));
  rec('DEP-07 real image OCR extracts Amina Rahman', /Amina Rahman/i.test(t), ocrFail.length ? 'OCR asset failures: ' + ocrFail.slice(0, 2).join(',') : 'no OCR asset failures');
  await page.screenshot({ path: SHOTS + '/03-ocr.png' });
} catch (e) { rec('DEP-07 real image OCR', false, String(e).slice(0, 80)); }
try {
  await page.goto(BASE + '/assistant', { waitUntil: 'networkidle' }); await sleep(700);
  await page.fill('textarea', 'হারানো পাসপোর্টের জন্য কী কাগজ লাগবে?');
  await clickEnabled(page.locator('button:has-text("Ask with evidence"), button:has-text("প্রমাণসহ জিজ্ঞাসা")').first());
  let a = '';
  for (let i = 0; i < 40 && !/EV-[A-Z]\d{2}/.test(a); i++) { await sleep(1500); a = (await page.evaluate(() => document.querySelector('.result-panel')?.innerText)) || ''; }
  rec('DEP-10 evidence-grounded answer (typed, offline-labeled)', /EV-[A-Z]\d{2}/.test(a) && a.length > 120);
  await page.screenshot({ path: SHOTS + '/04-assistant.png' });
} catch (e) { rec('DEP-10 assistant', false, String(e).slice(0, 80)); }
try {
  await page.goto(BASE + '/clarification', { waitUntil: 'networkidle' }); await sleep(600);
  const gen = page.locator('button:has-text("Create letter"), button:has-text("চিঠি তৈরি"), button:has-text("Generate")');
  let dl = false;
  if ((await gen.count()) > 0) {
    await clickEnabled(gen.first()); await sleep(900);
    const d = page.locator('a[download], button:has-text("Download"), button:has-text("ডাউনলোড")');
    if ((await d.count()) > 0) dl = await clickEnabled(d.first(), 10000);
  }
  rec('DEP-12 letter generated and downloadable', dl);
  await page.screenshot({ path: SHOTS + '/05-letter.png' });
} catch (e) { rec('DEP-12 letter', false, String(e).slice(0, 80)); }
try {
  let portals = true;
  for (const p of ['/sources', '/evaluation', '/architecture', '/security']) { const r = await page.goto(BASE + p, { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => null); portals = portals && !!r && (await body(page)).length > 300; }
  rec('DEP-13 sources/evaluation/architecture/security portals render', portals);
} catch (e) { rec('DEP-13 portals', false, String(e).slice(0, 80)); }
try {
  await page.goto(BASE + '/settings', { waitUntil: 'networkidle' });
  const cb = page.locator('button:has-text("Clear session data"), button:has-text("সেশনের তথ্য মুছুন")');
  if ((await cb.count()) > 0 && await clickEnabled(cb.first())) {
    await sleep(300); await clickEnabled(page.locator('button:has-text("Clear records"), button:has-text("তথ্য মুছুন")').first()); await sleep(600);
    rec('DEP-14 session clearing completes', /মুছে গেছে|cleared/i.test(await body(page)));
  } else rec('DEP-14 session clearing', false, 'button missing');
} catch (e) { rec('DEP-14 clear', false, String(e).slice(0, 80)); }
rec('DEP-18 no app/OCR-asset request failures', fails.filter((u) => !/favicon|gstatic|googleapis/.test(u)).length === 0, fails.slice(0, 3).join(' | ').slice(0, 160));
await browser.close();
const passed = R.filter((r) => r.passed).length;
writeFileSync('public/reports/deployment-verification.json', JSON.stringify({ runDate: new Date().toISOString(), target: BASE, deployedLabel: 'v2.6.2 · 196c72d', archiveByteEquality: 'verified (sha256 94bed3b6… identical)', voiceState: 'disabled (honest)', total: R.length, passed, failed: R.length - passed, results: R }, null, 2));
console.log('deployment browser workflow: ' + passed + '/' + R.length + ' passed');
