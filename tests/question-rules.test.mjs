import test from 'node:test';
import assert from 'node:assert/strict';
import {server} from './support.mjs';
const password='Fragen Kontingent Test 2026!';
const defaults={limit:3,requestCooldownSeconds:30,rejectionCooldownSeconds:60};
async function setup(t){
 const app=await server();t.after(()=>app.close());const admin=app.client();await admin.call();await admin.call('setup',{name:'Zentrale',password});await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
 const guests=[];for(const name of ['Vortragender','Fragender','Anderer Gast']){const c=app.client();await c.call();await c.call('register',{name,password,registrationPin:'0427'});c.id=c.state.me.id;guests.push(c);}
 const [p,a,b]=guests;app.fixture({action:'election-complete'});await admin.call('present',{targetId:p.id});return{app,admin,p,a,b,runId:admin.state.livePresentation.runId};
}
const allowance=c=>c.state.livePresentation.questions.allowance;
async function ask(c,runId){await c.call('question-request',{runId});return {runId,questionId:c.state.livePresentation.questions.queue.find(q=>q.askerId===c.id).id};}

test('Fragenregeln: Admin, CSRF, ganze Grenzen, atomare Validierung, Resetverhalten',async t=>{
 const {admin,a}=await setup(t);assert.deepEqual(admin.state.event.questionRules,defaults);
 await a.call('question-rules',defaults,403);await admin.call('question-rules',defaults,403,{headers:{'X-CSRF-Token':'wrong'}});
 for(const [key,values] of Object.entries({limit:[0,101,-1,1.5,'3',null,true],requestCooldownSeconds:[-1,3601,0.5,'30',null],rejectionCooldownSeconds:[-1,3601,0.5,'60',null]}))for(const value of values){await admin.call('question-rules',{...defaults,[key]:value},422);await admin.call();assert.deepEqual(admin.state.event.questionRules,defaults);}
 await admin.call('question-rules',{limit:100,requestCooldownSeconds:3600,rejectionCooldownSeconds:3600});
 const custom={limit:1,requestCooldownSeconds:0,rejectionCooldownSeconds:0};await admin.call('question-rules',custom);await admin.call('reset',{confirmation:'ZURÜCKSETZEN',password});assert.deepEqual(admin.state.event.questionRules,custom);
 await admin.call('factory-reset',{confirmation:'ALLES LÖSCHEN',password});assert.deepEqual(admin.state.event.questionRules,defaults);
});

test('Kontingent: nur Annahme zählt, exakt drei, Abbruch zählt weiter; Konten/Vorträge getrennt, Neustart/Login kein Auffüllen',async t=>{
 const {admin,p,a,b,runId}=await setup(t);await admin.call('question-rules',{...defaults,requestCooldownSeconds:0,rejectionCooldownSeconds:0});
 let body=await ask(a,runId);assert.deepEqual(allowance(a),{limit:3,used:0,remaining:3});await a.call('question-cancel',body);assert.equal(allowance(a).used,0);
 body=await ask(a,runId);await p.call('question-reject',body);await a.call();assert.equal(allowance(a).remaining,3);
 for(let i=1;i<=3;i++){
  body=await ask(a,runId);await p.call('question-accept',body);await a.call();assert.deepEqual(allowance(a),{limit:3,used:i,remaining:3-i});
  if(i===2)await admin.call('question-abort',body);else await a.call('question-finish',{...body,result:i===1?'satisfied':'unsatisfied'});
 }
 await a.call('question-request',{runId,remaining:999},409);await admin.call();const seq=admin.state.questionAudio.sequence;await a.call('question-request',{runId},409);await admin.call();assert.equal(admin.state.questionAudio.sequence,seq);
 await b.call();assert.deepEqual(allowance(b),{limit:3,used:0,remaining:3});
 await admin.call('present',{targetId:null});await admin.call('present',{targetId:p.id});const restarted=admin.state.livePresentation.runId;await a.call('logout',{});await a.call('login',{name:'Fragender',password});assert.equal(allowance(a).remaining,0);await a.call('question-request',{runId:restarted},409);
 await admin.call('present',{targetId:b.id});await a.call();assert.equal(allowance(a).remaining,3);await ask(a,admin.state.livePresentation.runId);
});

test('Live-Kontingent: Erhöhen/Senken sofort; wartende Annahme erneut geprüft, aktive Frage bleibt abschließbar',async t=>{
 const {admin,p,a,runId}=await setup(t);await admin.call('question-rules',{limit:3,requestCooldownSeconds:0,rejectionCooldownSeconds:0});
 let body=await ask(a,runId);await p.call('question-accept',body);await a.call('question-finish',{...body,result:'satisfied'});
 body=await ask(a,runId);await admin.call('question-rules',{limit:1,requestCooldownSeconds:0,rejectionCooldownSeconds:0});await p.call('question-accept',body,409);assert.equal(admin.state.livePresentation.questions.queue[0].allowance.remaining,0);await p.call('question-reject',body);
 await a.call('question-request',{runId},409);await admin.call('question-rules',{limit:2,requestCooldownSeconds:0,rejectionCooldownSeconds:0});body=await ask(a,runId);await admin.call('question-accept',body);await a.call();assert.equal(allowance(a).used,2);
 await admin.call('question-rules',{limit:1,requestCooldownSeconds:0,rejectionCooldownSeconds:0});await a.call();assert.deepEqual(allowance(a),{limit:1,used:2,remaining:0});await a.call('question-finish',{...body,result:'unsatisfied'});
});

test('Live-Sperrzeiten: von Originalzeitpunkten neu berechnet, auch kürzer/0, längere Sperre gewinnt',async t=>{
 const {admin,p,a,runId}=await setup(t);let body=await ask(a,runId);const created=a.state.livePresentation.questions.requestAvailableAtMs-30000;await a.call('question-cancel',body);
 await admin.call('question-rules',{...defaults,requestCooldownSeconds:120});await a.call();assert.equal(a.state.livePresentation.questions.requestAvailableAtMs,created+120000);await a.call('question-request',{runId},429);
 await admin.call('question-rules',{...defaults,requestCooldownSeconds:0});body=await ask(a,runId);await p.call('question-reject',body);await a.call();const rejected=a.state.livePresentation.questions.requestRejectedAtMs;
 await admin.call('question-rules',{limit:3,requestCooldownSeconds:0,rejectionCooldownSeconds:180});await a.call();assert.equal(a.state.livePresentation.questions.requestAvailableAtMs,rejected+180000);assert.equal(a.state.livePresentation.questions.requestRejectedUntilMs,rejected+180000);
 await admin.call('question-rules',{limit:3,requestCooldownSeconds:3600,rejectionCooldownSeconds:0});await a.call();assert.ok(a.state.livePresentation.questions.requestAvailableAtMs>rejected+3500000);await a.call('question-request',{runId},429);
 await admin.call('question-rules',{limit:3,requestCooldownSeconds:0,rejectionCooldownSeconds:0});await ask(a,runId);assert.equal(allowance(a).used,0);
});

test('Parallele Annahme: genau einmal abbuchen und nur eine aktive Frage',async t=>{
 const {admin,p,a,runId}=await setup(t);const body=await ask(a,runId);const results=await Promise.allSettled([p.call('question-accept',body),admin.call('question-accept',body)]);assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.equal(results.find(x=>x.status==='rejected').reason.actual,409);await a.call();assert.equal(allowance(a).used,1);
});
