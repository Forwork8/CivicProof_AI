// Explicit target required. By default no model calls, no authenticated writes.
// --live performs exactly one synthetic assistant POST; only run with owner budget approval.
import assert from 'node:assert/strict';
const target=process.env.CIVIC_DEPLOYMENT_URL;
if(!target)throw Error('Set CIVIC_DEPLOYMENT_URL to the authorized HTTPS deployment URL.');
const u=new URL(target);assert.equal(u.protocol,'https:');assert.equal(u.username+u.password+u.search+u.hash,'');
const origin=u.origin;
const get=async p=>{const res=await fetch(origin+p,{redirect:'error',signal:AbortSignal.timeout(30000)});assert.equal(res.status,200,p);return res.json();};
const readiness=await get('/api/readiness');
assert.equal(readiness.syntheticOnly,true);
if(process.env.CIVIC_EXPECTED_COMMIT)assert.equal(readiness.commit,process.env.CIVIC_EXPECTED_COMMIT);
console.log('PASS: deployment identity and synthetic scope',readiness.commit);
for(const p of ['/','/transparency']){const r=await fetch(origin+p,{redirect:'error',signal:AbortSignal.timeout(30000)});assert.equal(r.status,200,p);assert.ok(r.headers.get('x-content-type-options')?.includes('nosniff'));await r.text();}
console.log('PASS: public pages and response header');
console.log('AI:',readiness.ai.state,'review:',readiness.review.state);
if(process.argv.includes('--live')){
  const res=await fetch(origin+'/api/assistant',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query:'হারানো পাসপোর্টের জন্য কী কাগজ লাগবে?',context:{lost:true},sessionId:'authorized-release-smoke'}),redirect:'error',signal:AbortSignal.timeout(55000)});
  assert.equal(res.status,200);const answer=await res.json();
  assert.equal(answer.mode,'live','live inference not demonstrated');
  assert.ok(answer.chatModel && answer.claims?.length>0 && answer.claims.every(c=>c.evidenceIds?.every(id=>answer.evidence?.some(e=>e.evidenceId===id))));
  console.log('PASS: live provider response with cited model claims',answer.provider,answer.chatModel);
}else console.log('BLOCKED/NOT RUN: live model verification (use --live with approved budget).');
console.log('Hosted authenticated workflow and specialist review require separate evidence; no full production claim.');
