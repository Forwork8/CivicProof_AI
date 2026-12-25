import assert from 'node:assert/strict';
import {FEE_REFERENCE, answerFeeReference, OFFICIAL_SERVICE_LINKS} from '../lib/civic/service-transparency.mjs';
const expected=[[4025,6325,8625],[5750,8050,10350],[6325,8625,12075],[8050,10350,13800]];
assert.deepEqual(FEE_REFERENCE.rows.map(r=>[r.regular,r.express,r.superExpress]),expected);
for(const [q,lang] of [['পাসপোর্ট অফিসে সরকারি নির্ধারিত ফি কত?','bn'],['What is the official passport fee?','en'],['passport fee koto','banglish']]){
  const result=answerFeeReference(q,lang);
  assert.equal(result?.gate,'published-fee-reference');
  assert.equal(result.mode,'offline');
  assert.equal(result.findingStatus,'NEEDS_REVIEW');
  assert.equal(result.claims.length,0);
  assert.equal(result.sourceLinks[0].url,FEE_REFERENCE.url);
}
const unsupported=answerFeeReference('Is it mandatory to pay an extra unofficial fee to the officer?','en');
assert.equal(unsupported?.findingStatus,'ABSTAIN');
assert.match(unsupported.answer,/does not establish/);
for(const q of ['What is the passport fee for a UK mission?','Do I need a bank statement?','Lost passport requirements','What is the fee and how do I correct my name?','',null])assert.equal(answerFeeReference(q),null);
assert.equal(OFFICIAL_SERVICE_LINKS.length,3);
console.log('PASS: structured fee reference, language, cautious unofficial-fee guidance, compound/out-of-scope rejection, links.');
