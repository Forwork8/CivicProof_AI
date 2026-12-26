import assert from 'node:assert/strict';
import { validateAnswer, sanitizeQuestions } from '../lib/civic/ai/validate.mjs';
import { redactForInference } from '../lib/civic/privacy.mjs';
import { consumeBudget, modelCallCount, resetLimitsForTest, sharedStoreConfigured } from '../lib/civic/ai/limits.mjs';
import { providerStatus, recordVerification, recordProviderFailure, resetVerificationForTest, resolveAIConfig, verifyProvider } from '../lib/civic/ai/provider.mjs';

const clauses = [{evidenceId:'EV-D01',sourceId:'S1',ruleIds:[],service:'reissue',reviewStatus:'DRAFT',originalPassage:'Passport application requires 2 photographs.'}];
function validate(text, verdict='supported') {
  return validateAnswer({claims:[{text,evidenceIds:['EV-D01'],verdict}]},clauses,new Map(),new Map());
}
assert.equal(validate('Passport application requires 2 photographs.').renderable.length,1);
assert.equal(validate('Passport application requires 99 photographs.').rejected[0].reason,'numeric-mismatch');
assert.equal(validate('Passport application requires ২ photographs.').renderable.length,1);
assert.equal(validate('Passport application requires 2 photographs.','contradicted').rejected[0].reason,'unsupported-verdict');
assert.equal(validate('Passport application requires no photographs.').rejected[0].reason,'negation-mismatch');
assert.equal(validate('Passport application requires 2 photographs.','unavailable').renderable.length,0);
assert.equal(validate('Passport application requires 2 photographs. ID 1234567890123').rejected[0].reason,'private-content');
assert.equal(sanitizeQuestions(['Can you email sample@example.invalid?','Was your passport lost?']).length,1);
for (const value of ['ab1234567','১২৩45৬৭৮৯','123456789012345678','12/04/1998']) {
  assert.ok(!redactForInference(value).redacted.includes(value),'synthetic mixed-case/digit/date string must be redacted');
}
const names=['OPENAI_API_KEY','GEMINI_API_KEY','OPENAI_BASE_URL','UPSTASH_REDIS_REST_URL','UPSTASH_REDIS_REST_TOKEN','AI_ENABLED','AI_PROVIDER'];
const original=Object.fromEntries(names.map(k=>[k,process.env[k]]));
try {
  process.env.AI_ENABLED='true'; process.env.AI_PROVIDER='openai';
  delete process.env.GEMINI_API_KEY; delete process.env.OPENAI_BASE_URL;
  process.env.OPENAI_API_KEY='test-only-placeholder';
  process.env.UPSTASH_REDIS_REST_URL='http://redis.example.invalid';
  process.env.UPSTASH_REDIS_REST_TOKEN='test-only-placeholder';
  assert.equal(sharedStoreConfigured(),false,'plaintext Redis disabled');
  recordVerification('openai','test-model','gpt-4o-mini');
  assert.equal((await providerStatus(resolveAIConfig())).state,'NOT_CONFIGURED','historical verification cannot override missing protection');
  const smoke=await verifyProvider(resolveAIConfig());
  assert.equal(smoke.verified,false,'no unbudgeted smoke call');
  process.env.UPSTASH_REDIS_REST_URL='https://redis.example.invalid';
  resetVerificationForTest(); resetLimitsForTest();
  const cfg=resolveAIConfig();
  assert.equal((await providerStatus({...cfg,baseUrl:'http://example.invalid'})).state,'NOT_CONFIGURED');
  recordVerification('openai','test-model',cfg.chatModel);
  assert.equal((await providerStatus(cfg)).state,'LIVE_VERIFIED');
  assert.equal((await providerStatus({...cfg,chatModel:'other-model'})).state,'CONFIGURED_UNVERIFIED');
  delete process.env.OPENAI_API_KEY;
  assert.equal((await providerStatus(cfg)).state,'NOT_CONFIGURED');
  process.env.GEMINI_API_KEY='test-only-gemini-placeholder';
  resetVerificationForTest();
  assert.equal((await providerStatus(cfg)).state,'NOT_CONFIGURED','Gemini key must not enable OpenAI endpoint');
  const geminiCfg={...cfg,baseUrl:'https://generativelanguage.googleapis.com/v1beta/openai'};
  assert.equal((await providerStatus(geminiCfg)).state,'CONFIGURED_UNVERIFIED','official Gemini endpoint recognizes Gemini key');
  assert.equal((await providerStatus({...geminiCfg,baseUrl:'https://generativelanguage.googleapis.com.example.invalid/v1beta/openai'})).state,'NOT_CONFIGURED','Gemini key must not enable impostor origin');
  delete process.env.GEMINI_API_KEY;
  recordProviderFailure('openai','test-secret-should-not-appear');
  process.env.OPENAI_API_KEY='test-only-placeholder';
  assert.ok(!(await providerStatus(cfg)).reason.includes('test-secret'));
  // All shared-store requests use an injected deterministic transport; no external network.
  for (const result of [[{result:1.5},{result:true}],[{result:1},{result:null}],[{result:1},{result:'OK'}]]) {
    const denied=await consumeBudget({kind:'llm',limits:{dailyBudget:5},provider:'openai',transport:{fetch:async()=>({ok:true,json:async()=>result})}});
    assert.equal(denied.allowed,false,'malformed transaction fails closed');
  }
  const allowed=await consumeBudget({kind:'llm',limits:{dailyBudget:5},provider:'openai',transport:{fetch:async()=>({ok:true,json:async()=>[{result:1},{result:1}]})}});
  assert.equal(allowed.allowed,true);
  assert.equal(modelCallCount(),1,'global-store reservation is counted in runtime smoke budget');
} finally {
  for(const k of names) original[k]===undefined ? delete process.env[k] : process.env[k]=original[k];
  resetVerificationForTest();resetLimitsForTest();
}
console.log('PASS: numeric/polarity/verdict validation, PII redaction, credential-aware status and strict shared-store budgets.');
