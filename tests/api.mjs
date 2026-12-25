import assert from 'node:assert/strict';import fs from 'node:fs';import ts from 'typescript';import {pathToFileURL} from 'node:url';
const source=fs.readFileSync('app/api/evidence/route.ts','utf8').replace('@/lib/civic/request-body.mjs',pathToFileURL(process.cwd()+'/lib/civic/request-body.mjs').href).replace('@/lib/civic/engine.mjs',pathToFileURL(process.cwd()+'/lib/civic/engine.mjs').href);
const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const {GET,POST}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const get=await GET();assert.equal(get.status,200);const registry=await get.json();assert.ok(registry.rules.length>=16,'rule registry must not shrink');assert.ok(new Set(registry.rules.map(r=>r.id)).size===registry.rules.length,'rule ids must be unique');assert.equal(registry.model,'none');
for(const [name,body,status] of [['unknown request',{action:'check',query:'A bank statement'},200],['empty query',{action:'check',query:''},400],['wrong action',{action:'approve',query:'test'},400],['oversized query',{action:'check',query:'x'.repeat(2001)},400],['oversized body',{action:'check',query:'x'.repeat(13000)},413],['requirements',{action:'requirements',context:{age:'28',lost:true}},200]]){const r=await POST(new Request('https://civicproof.test/api/evidence',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}));assert.equal(r.status,status,name);if(name==='unknown request')assert.equal((await r.json()).status,'Needs official clarification');console.log('PASS API:',name)}
const malformed=await POST(new Request('https://civicproof.test/api/evidence',{method:'POST',body:'{'}));assert.equal(malformed.status,400);console.log('API validation passed.');

// Assistant route: offline mode (AI_ENABLED=false) keeps every test deterministic.
process.env.AI_ENABLED='false';
const aSource=fs.readFileSync('app/api/assistant/route.ts','utf8')
 .replace('@/lib/civic/request-body.mjs',pathToFileURL(process.cwd()+'/lib/civic/request-body.mjs').href)
 .replace('@/lib/civic/ai/generate.mjs',pathToFileURL(process.cwd()+'/lib/civic/ai/generate.mjs').href)
 .replace('@/lib/civic/ai/provider.mjs',pathToFileURL(process.cwd()+'/lib/civic/ai/provider.mjs').href)
 .replace('@/lib/civic/ai/limits.mjs',pathToFileURL(process.cwd()+'/lib/civic/ai/limits.mjs').href);
const aCode=ts.transpileModule(aSource,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const A=await import('data:text/javascript;base64,'+Buffer.from(aCode).toString('base64'));
const aGet=await A.GET();assert.equal(aGet.status,200);const aStatus=await aGet.json();
assert.equal(aStatus.ai.state,'DISABLED');assert.equal(aStatus.ai.available,false);
assert.ok(aStatus.ai.reason.includes('AI_ENABLED'),'disabled reason recorded');
assert.ok(aStatus.privacy.includes('redacted'),'privacy statement present');
assert.ok(!JSON.stringify(aStatus).match(/sk-[a-zA-Z0-9]{10,}/),'no credential material in status');
for(const [name,body,status] of [
 ['assistant offline answer',{query:'হারানো পাসপোর্টের জন্য কী কাগজ লাগবে?'},200],
 ['assistant gated uncertain',{query:'A bank statement for my passport'},200],
 ['assistant missing query',{},400],
 ['assistant null JSON',null,400],
 ['assistant array JSON',[],400],
 ['assistant official fee',{query:'What is the official passport fee?'},200],
 ['assistant oversized body',{query:'x'.repeat(13000)},413],
]){const r=await A.POST(new Request('https://civicproof.test/api/assistant',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}));assert.equal(r.status,status,name);
 if(status===200){const result=await r.json();assert.ok(['offline','gated'].includes(result.mode),name+' mode labeled');
  if(name==='assistant offline answer'){assert.ok(result.evidence.length>0,'evidence attached');assert.equal(result.claims.length,0,'offline retrieval must not manufacture validated model claims');}
  if(name==='assistant official fee'){assert.equal(result.gate,'published-fee-reference');assert.equal(result.claims.length,0);assert.ok(result.sourceLinks[0].url.includes('epassport.gov.bd'));}
  if(name==='assistant gated uncertain'){assert.equal(result.gate,'uncertain-query','gate reason recorded');assert.equal(result.claims.length,0,'no claims without evidence');}}
 console.log('PASS API:',name);}
// Session rate limit: the 11th call with the same session id is refused.
let limited=false;
for(let i=0;i<12;i++){const r=await A.POST(new Request('https://civicproof.test/api/assistant',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query:'হারানো পাসপোর্টের জন্য কী কাগজ লাগবে?',sessionId:'api-test-session'})}));if(r.status===429){limited=true;break;}}
assert.ok(limited,'session rate limit eventually refuses');console.log('PASS API: assistant rate limit');
delete process.env.AI_ENABLED;

// ── v2.6.2 assistant scenarios: paid-protection vs general abuse (separated) ──
// A paid provider key WITHOUT the distributed protection store must produce a
// clearly labeled OFFLINE response (never 429, never live), while genuine
// session abuse is still rate-limited with the paid key present.
const prevPaidKey = process.env.OPENAI_API_KEY;
try {
  process.env.OPENAI_API_KEY = 'sk-test-paid-scenario-only';
  const paidResp = await A.POST(new Request('https://civicproof.test/api/assistant', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: 'হারানো পাসপোর্টের জন্য কী কাগজ লাগবে?', sessionId: 'paid-protection-scenario' }) }));
  assert.equal(paidResp.status, 200, 'protection-blocked paid path answers 200, not 429');
  const paidBody = await paidResp.json();
  assert.equal(paidBody.mode, 'offline', 'blocked paid inference falls back to the labeled offline mode');
  assert.ok(/NOT activated|not activated/.test(paidBody.note || ''), 'the offline note states the protection reason: ' + (paidBody.note || '').slice(0, 120));
  assert.ok(paidBody.evidence.length > 0, 'offline evidence still attached');
  console.log('PASS API: assistant paid-protection → labeled offline (not 429)');
  let abuseLimited = false;
  for (let i = 0; i < 12; i++) {
    const r = await A.POST(new Request('https://civicproof.test/api/assistant', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: 'হারানো পাসপোর্টের জন্য কী কাগজ লাগবে?', sessionId: 'paid-abuse-scenario' }) }));
    if (r.status === 429) { abuseLimited = true; break; }
  }
  assert.ok(abuseLimited, 'genuine session abuse is still rate-limited even while the paid provider is protection-blocked');
  console.log('PASS API: assistant abuse still rate-limited (protection ≠ abuse exemption)');
} finally {
  if (prevPaidKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = prevPaidKey;
  const { resetLimitsForTest: rl } = await import(pathToFileURL(process.cwd()+'/lib/civic/ai/limits.mjs').href);
  rl();
}
console.log('Assistant API validation passed.');

// ── v2.7.0: server failures map to 500, input errors stay 400 ──
// The independent review found one catch-all 400 for every failure in the
// assistant POST handler. The route now separates the phases; this test
// simulates a generation-dependency exception (a failing answerQuery module
// injected in place of the real one) and asserts the contract:
//   dependency crash → 500 retryable, never "correct your question"
//   malformed JSON   → 400 input error, on the very same route
const failingGenerate = 'export async function answerQuery(){throw new Error("simulated engine outage");}';
const fSource=fs.readFileSync('app/api/assistant/route.ts','utf8')
 .replace('@/lib/civic/request-body.mjs',pathToFileURL(process.cwd()+'/lib/civic/request-body.mjs').href)
 .replace("'@/lib/civic/ai/generate.mjs'","'data:text/javascript;base64,"+Buffer.from(failingGenerate).toString('base64')+"'")
 .replace("'@/lib/civic/ai/provider.mjs'","'"+pathToFileURL(process.cwd()+'/lib/civic/ai/provider.mjs').href+"'")
 .replace("'@/lib/civic/ai/limits.mjs'","'"+pathToFileURL(process.cwd()+'/lib/civic/ai/limits.mjs').href+"'");
const fCode=ts.transpileModule(fSource,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const F=await import('data:text/javascript;base64,'+Buffer.from(fCode).toString('base64'));
const { resetLimitsForTest: rlF } = await import(pathToFileURL(process.cwd()+'/lib/civic/ai/limits.mjs').href);
rlF();
const crash=await F.POST(new Request('https://civicproof.test/api/assistant',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query:'হারানো পাসপোর্টের জন্য কী কাগজ লাগবে?'})}));
assert.equal(crash.status,500,'a dependency exception is a server failure (500), never a 400');
assert.ok((await crash.json()).error.includes('unavailable'),'the 500 message is retryable, not a correction request');
console.log('PASS API: assistant dependency failure → 500 (not 400)');
const badJson=await F.POST(new Request('https://civicproof.test/api/assistant',{method:'POST',body:'{'}));
assert.equal(badJson.status,400,'malformed JSON stays a 400 input error');
assert.ok((await badJson.json()).error.includes('Invalid JSON'),'input errors keep their specific message');
console.log('PASS API: assistant malformed JSON → 400 (input/server classes distinguished)');
console.log('Assistant error-class validation passed.');

// ── Transcribe route (v2.6.1): explicit-enable gate + server-side validation ──
// The next/server shim lets the route module import without a Next.js server.
const nextShim = "data:text/javascript;base64," + Buffer.from(
  "class NextRequest extends Request {} const NextResponse = { json: (body, init) => Response.json(body, init) }; export { NextRequest, NextResponse };"
).toString("base64");
const tSource = fs.readFileSync('app/api/transcribe/route.ts','utf8')
  .replace("'next/server'", JSON.stringify(nextShim))
  .replace('@/lib/civic/ai/limits.mjs', pathToFileURL(process.cwd()+'/lib/civic/ai/limits.mjs').href)
  .replace('@/lib/civic/ai/provider.mjs', pathToFileURL(process.cwd()+'/lib/civic/ai/provider.mjs').href)
  .replace('@/lib/civic/voice/transcribe.mjs', pathToFileURL(process.cwd()+'/lib/civic/voice/transcribe.mjs').href);
const tCode = ts.transpileModule(tSource, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const T = await import('data:text/javascript;base64,' + Buffer.from(tCode).toString('base64'));
const { resetLimitsForTest } = await import(pathToFileURL(process.cwd()+'/lib/civic/ai/limits.mjs').href);
function makeWav(durationSeconds){const sampleRate=8000,bits=16,channels=1,byteRate=sampleRate*channels*bits/8,dataBytes=Math.round(durationSeconds*byteRate);const buf=Buffer.alloc(44+dataBytes);buf.write('RIFF',0,'ascii');buf.writeUInt32LE(36+dataBytes,4);buf.write('WAVE',8,'ascii');buf.write('fmt ',12,'ascii');buf.writeUInt32LE(16,16);buf.writeUInt16LE(1,20);buf.writeUInt16LE(channels,22);buf.writeUInt32LE(sampleRate,24);buf.writeUInt32LE(byteRate,28);buf.writeUInt16LE(bits,32);buf.writeUInt16LE(channels,34);buf.write('data',36,'ascii');buf.writeUInt32LE(dataBytes,40);return buf;}
const tForm = (fields) => { const f = new FormData(); for (const [k,v] of Object.entries(fields)) f.append(k, v); return new Request('https://civicproof.test/api/transcribe', { method: 'POST', body: f }); };
const prevTrEnabled = process.env.AI_TRANSCRIPTION_ENABLED, prevTrProvider = process.env.AI_TRANSCRIPTION_PROVIDER, prevOpenaiKey = process.env.OPENAI_API_KEY;
resetLimitsForTest();
try {
  delete process.env.AI_TRANSCRIPTION_ENABLED;
  const gDisabled = await T.GET();
  const gDisabledBody = await gDisabled.json();
  assert.equal(gDisabled.status, 200); assert.equal(gDisabledBody.state, 'disabled'); assert.equal(gDisabledBody.enabled, false);
  assert.ok(gDisabledBody.reason.includes('AI_TRANSCRIPTION_ENABLED'), 'disabled reason names the gate'); console.log('PASS API: transcribe unset stays disabled (GET)');
  const pDisabled = await T.POST(tForm({ consent: 'true' }));
  assert.equal(pDisabled.status, 503, 'unset enable must never accept audio'); console.log('PASS API: transcribe unset refuses POST');

  process.env.AI_TRANSCRIPTION_ENABLED = 'true';
  process.env.AI_TRANSCRIPTION_PROVIDER = 'openai';
  delete process.env.OPENAI_API_KEY;
  const pNoCreds = await T.POST(tForm({ consent: 'true' }));
  assert.equal(pNoCreds.status, 503, 'enabled without credentials is still unavailable'); console.log('PASS API: transcribe enabled-without-credentials refuses');
  const gNoCreds = await T.GET(); const gNoCredsBody = await gNoCreds.json();
  assert.equal(gNoCredsBody.state, 'not-configured'); assert.equal(gNoCredsBody.enabled, true);
  assert.deepEqual(gNoCredsBody.languages.verified, [], 'no language claimed verified without a benchmark');
  assert.ok(gNoCredsBody.languages.supported.includes('bn'), 'supported languages stay documented'); console.log('PASS API: transcribe language honesty (supported differs from verified)');

  process.env.OPENAI_API_KEY = 'sk-dummy-for-validation-only';
  const wavBlob = (seconds) => new Blob([makeWav(seconds)], { type: 'audio/wav' });
  const pNoConsent = await T.POST(tForm({ audio: wavBlob(1) }));
  assert.equal(pNoConsent.status, 403, 'consent is enforced server-side'); console.log('PASS API: transcribe consent enforced');
  const pNoAudio = await T.POST(tForm({ consent: 'true' }));
  assert.equal(pNoAudio.status, 400, 'audio required'); console.log('PASS API: transcribe audio required');
  const pDeclaredTooLong = await T.POST(tForm({ consent: 'true', audio: wavBlob(2), durationMs: '60000' }));
  assert.equal(pDeclaredTooLong.status, 413, 'declared duration over the bound is refused'); console.log('PASS API: transcribe declared duration bounded');
  const pActualTooLong = await T.POST(tForm({ consent: 'true', audio: wavBlob(31), durationMs: '5000' }));
  assert.equal(pActualTooLong.status, 413, 'a 31s WAV measured from the RIFF header is refused regardless of the declared duration'); console.log('PASS API: transcribe actual WAV duration enforced');
  const pBadMime = await T.POST(tForm({ consent: 'true', audio: new Blob([Buffer.concat([Buffer.from([0xff, 0xe0]), Buffer.alloc(120, 0x11)])], { type: 'audio/wav' }), durationMs: '1000' }));
  assert.equal(pBadMime.status, 400, 'declared MIME must match the container signature'); console.log('PASS API: transcribe MIME-signature mismatch rejected');

  // ── v2.6.2: server-side duration measurement for EVERY accepted container ──
  const ebmlSize=(v)=>{if(v<0x80){const b=Buffer.alloc(1);b.writeUInt8(v|0x80);return b;}const b=Buffer.alloc(2);b.writeUInt16BE(v|0x4000);return b;};
  const el=(id,p)=>Buffer.concat([id,ebmlSize(p.length),p]);
  const makeWebm=(durationUnits,timescale=1_000_000,omitDuration=false)=>{
    const header=el(Buffer.from([0x1a,0x45,0xdf,0xa3]),Buffer.alloc(8,1));
    const children=[];const scale=Buffer.alloc(4);scale.writeUInt32BE(timescale);
    children.push(el(Buffer.from([0x2a,0xd7,0xb1]),scale));
    if(!omitDuration){const d=Buffer.alloc(8);d.writeDoubleBE(durationUnits);children.push(el(Buffer.from([0x44,0x89]),d));}
    const info=el(Buffer.from([0x15,0x49,0xa9,0x66]),Buffer.concat(children));
    const seg=Buffer.from([0x18,0x53,0x80,0x67,0x01,0xff,0xff,0xff,0xff,0xff,0xff,0xff]);
    return Buffer.concat([header,seg,info,Buffer.alloc(64)]);
  };
  const box=(type,payload)=>{const b=Buffer.alloc(8+payload.length);b.writeUInt32BE(8+payload.length,0);b.write(type,4,'ascii');payload.copy(b,8);return b;};
  const makeMp4=(ticks,timescale)=>{const mvhd=Buffer.alloc(100);mvhd.writeUInt32BE(0,0);mvhd.writeUInt32BE(timescale,12);mvhd.writeUInt32BE(ticks,16);return Buffer.concat([box('ftyp',Buffer.from('M4A isom')),box('moov',box('mvhd',mvhd)),Buffer.alloc(32)]);};
  const pOggRejected = await T.POST(tForm({ consent: 'true', audio: new Blob([Buffer.concat([Buffer.from([0x4f,0x67,0x67,0x53]),Buffer.alloc(400)])], { type: 'audio/ogg' }), durationMs: '2000' }));
  assert.equal(pOggRejected.status, 400, 'Ogg is rejected by format policy (duration unverifiable server-side)'); console.log('PASS API: transcribe Ogg rejected by format policy');
  const pWebmTooLong = await T.POST(tForm({ consent: 'true', audio: new Blob([makeWebm(45000)], { type: 'audio/webm' }), durationMs: '2000' }));
  assert.equal(pWebmTooLong.status, 413, 'a 45s WebM measured from the EBML Info is refused regardless of the declared duration'); console.log('PASS API: transcribe WebM actual duration enforced');
  const pWebmNoDuration = await T.POST(tForm({ consent: 'true', audio: new Blob([makeWebm(0, 1_000_000, true)], { type: 'audio/webm' }), durationMs: '2000' }));
  assert.equal(pWebmNoDuration.status, 400, 'a WebM without a measurable Duration element is rejected as unverifiable'); console.log('PASS API: transcribe unverifiable duration rejected');
  const pMp4TooLong = await T.POST(tForm({ consent: 'true', audio: new Blob([makeMp4(60000, 1000)], { type: 'audio/mp4' }), durationMs: '2000' }));
  assert.equal(pMp4TooLong.status, 413, 'a 60s MP4 measured from moov/mvhd is refused'); console.log('PASS API: transcribe MP4 actual duration enforced');
  const pProtected = await T.POST(tForm({ consent: 'true', audio: new Blob([makeWebm(5000)], { type: 'audio/webm' }), durationMs: '5000' }));
  assert.equal(pProtected.status, 503, 'a fully valid paid transcription request is refused while the distributed protection store is unconfigured');
  assert.ok(String((await pProtected.json()).error || '').includes('not activated'), 'the refusal is honestly labeled as a protection gate, not a client error'); console.log('PASS API: transcribe paid protection gate labeled (503)');
} finally {
  if (prevTrEnabled === undefined) delete process.env.AI_TRANSCRIPTION_ENABLED; else process.env.AI_TRANSCRIPTION_ENABLED = prevTrEnabled;
  if (prevTrProvider === undefined) delete process.env.AI_TRANSCRIPTION_PROVIDER; else process.env.AI_TRANSCRIPTION_PROVIDER = prevTrProvider;
  if (prevOpenaiKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = prevOpenaiKey;
  resetLimitsForTest();
}
console.log('Transcribe API validation passed.');

// Contract cases: exact byte boundary, malformed UTF-8, timed-out chunked
// streams and compound evidence referential integrity.
const { readBoundedJson } = await import('../lib/civic/request-body.mjs');
const makeStream = chunks => new Request('https://civicproof.test/api/evidence',{method:'POST',duplex:'half',body:new ReadableStream({start(c){for(const part of chunks)c.enqueue(part);c.close();}})});
const encoder=new TextEncoder();
assert.equal((await readBoundedJson(makeStream([encoder.encode('{"x":"'+ 'ক'.repeat(4000)+'"}')]))).status,413);
assert.equal((await readBoundedJson(makeStream([new Uint8Array([0x7b,0xff,0x7d])]))).status,400);
const stalled=new Request('https://civicproof.test/api/evidence',{method:'POST',duplex:'half',body:new ReadableStream({start(c){c.enqueue(encoder.encode('{'));},cancel(){return new Promise(()=>{});}})});
assert.equal((await readBoundedJson(stalled,12000,20)).status,408);
const over = await A.POST(makeStream([encoder.encode('{"query":"'+ 'a'.repeat(2001)+'"}')]));
assert.equal(over.status,400);
const {answerQuery}=await import('../lib/civic/ai/generate.mjs');
const compound=await answerQuery('lost passport, correction, marriage, NOC and divorce documents');
assert.equal(compound.mode,'compound');
const seen = new Set(compound.evidence.map(e=>e.evidenceId));
for(const f of compound.subFindings){assert.ok(f.evidenceIds.every(id=>seen.has(id)),'each cited sub-finding ID resolves to a returned evidence record');if(f.excerpt)assert.ok(seen.has(f.excerpt.evidenceId));}
console.log('PASS: byte-bounded streaming, timeout, malformed UTF-8, early query cap and compound citation integrity.');
