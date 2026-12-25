// Opt-in PostgreSQL/WASM migration test, no network, no real personal data.
// Install @electric-sql/pglite separately; CIVIC_PGLITE_MODULE can point at a
// local installed package entry. This verifies SQL/RLS in-process, not a hosted Supabase.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const {PGlite} = await import(process.env.CIVIC_PGLITE_MODULE || '@electric-sql/pglite');
const db = new PGlite();
const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002',r='00000000-0000-4000-8000-000000000003',ad='00000000-0000-4000-8000-000000000004';
let checks=0;
const check=(condition,label)=>{assert.ok(condition,label);checks++;console.log('PASS DB:',label);};
async function act(uid){await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[uid]);await db.exec('set role authenticated');}
async function reject(sql,args,label){let blocked=false;try{const q=await db.query(sql,args);blocked=q.affectedRows===0 && q.rows.length===0;}catch{blocked=true;}check(blocked,label);}
try{
 await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin;
 create schema auth; create table auth.users(id uuid primary key,email text not null);
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 create function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.role',true),''),'authenticated') $$;
 grant usage on schema auth to anon,authenticated,service_role; grant execute on all functions in schema auth to anon,authenticated,service_role;`);
 for(const file of ['0001_human_review.sql','0002_security_closure.sql','0003_activation_gate.sql','0004_workflow_authority.sql','0005_review_transaction.sql']) await db.exec(await readFile(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'));
 await db.exec('grant usage on schema public to authenticated; grant select,insert,update,delete on all tables in schema public to authenticated; grant usage,select on all sequences in schema public to authenticated;');
 for(const [id,role] of [[a,'citizen'],[b,'citizen'],[r,'reviewer'],[ad,'admin']]){
  await db.query('insert into auth.users(id,email) values($1,$2)',[id,role+'-'+id.slice(-1)+'@example.invalid']);
  await db.query('insert into public.role_assignments(user_id,role) values($1,$2)',[id,role]);
 }
 await act(a);
 await reject('select public.current_role_of($1)',[ad],'arbitrary role helper RPC denied');
 await reject('select public.profile_active($1)',[ad],'arbitrary profile helper RPC denied');
 const submit="select public.submit_case('passport_reissue','DOCUMENT_DISCREPANCY',$1::jsonb,$2::jsonb,'v1',$3) as ref";
 const normal=JSON.stringify([{type:'NAME_COMPARISON',status:'DISCREPANCY',confirmed:true}]);
 const key='case-12345678-1234-4abc-8abc-123456abcdef';
 const ref=(await db.query(submit,[normal,'["EV-D03"]',key])).rows[0].ref;
 check(ref.startsWith('CP-'),'transaction returns case reference');
 const kase=(await db.query('select id from public.cases where public_reference=$1',[ref])).rows[0].id;
 check((await db.query('select status from public.review_requests where case_id=$1',[kase])).rows[0].status==='REQUESTED','submission creates assignable request');
 await reject(submit,[normal,'["EV-Z99"]',null],'unknown registry ID rejected at database');
 await reject(submit,[JSON.stringify([{type:'NAME_COMPARISON',status:'DISCREPANCY',confirmed:true,summary:'free text'}]),'[]',null],'nested arbitrary text rejected at database');
 await reject("insert into public.cases(owner_id,service,idempotency_key,case_status) values($1,'passport_reissue','direct','REVIEWED')",[a],'direct forged case status denied');
 await reject("insert into public.case_findings(case_id,finding_type,comparison_status,safe_summary) values($1,'NAME_COMPARISON','CONSISTENT','arbitrary')",[kase],'direct finding insert denied');
 await act(b);check((await db.query('select id from public.cases where id=$1',[kase])).rows.length===0,'cross-citizen case read denied');
 await act(ad);await db.query("select public.assign_reviewer($1,$2,'normal')",[kase,r]);
 check((await db.query('select status from public.review_requests where case_id=$1',[kase])).rows[0].status==='ASSIGNED','admin assignment succeeds');
 await act(r);
 await reject("update public.review_requests set status='STARTED' where case_id=$1",[kase],'direct request state write denied');
 await reject("insert into public.review_opinions(case_id,reviewer_id,review_outcome,opinion_text) values($1,$2,'INSUFFICIENT_EVIDENCE','direct')",[kase,r],'direct opinion write denied');
 await db.query('select public.start_review($1)',[kase]);
 check((await db.query('select case_status from public.cases where id=$1',[kase])).rows[0].case_status==='IN_REVIEW','transaction starts review');
 const op="select public.record_opinion($1,'PREPARATION_GUIDANCE_REVIEWED',$2,$3::jsonb,$4,$5) as id";
 await reject(op,[kase,'name mismatch','["EV-Z99"]','',null],'unknown opinion evidence rejected');
 await reject(op,[kase,'sample@example.invalid','[]','',null],'identifier-like opinion denied');
 const opinion=(await db.query(op,[kase,'Evidence reviewed.','["EV-D03"]','Synthetic case only.',null])).rows[0].id;
 check(!!opinion,'reviewer records opinion');
 await act(a);check((await db.query('select id from public.review_opinions where case_id=$1',[kase])).rows.length===1,'owner can read reviewed outcome');
 await act(ad);check((await db.query('select public.verify_audit_chain($1) as errors',[kase])).rows[0].errors===0,'transactional audit chain validates');
 await db.query("select public.transition_case($1,'CLOSED')",[kase]);
 await act(r);await reject(op,[kase,'Late correction','[]','',opinion],'closed case cannot be reopened by reviewer');
 check((await db.query('select id from public.review_requests where case_id=$1',[kase])).rows.length===0,'closed case removed from reviewer queue');
 await act(ad);check((await db.query('select case_status from public.cases where id=$1',[kase])).rows[0].case_status==='CLOSED','terminal case stays closed');
 await db.exec('reset role');await db.query('update public.profiles set active=false where user_id=$1',[ad]);await act(ad);
 await reject("select public.transition_case($1,'ARCHIVED')",[kase],'suspended administrator denied');
 console.log('PASS: '+checks+' current-migration DB checks; PostgreSQL WASM + auth shim, not hosted Supabase.');
}finally{await db.close();}
