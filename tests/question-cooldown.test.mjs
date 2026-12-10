import test from 'node:test';
import assert from 'node:assert/strict';
import {server} from './support.mjs';
const password='Fragen Sperrzeit Test 2026!';
async function setup(t){
 const app=await server();t.after(()=>app.close());const admin=app.client();await admin.call();await admin.call('setup',{name:'Zentrale',password});await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
 const guests=[];for(const name of ['Vortragender','Fragender','Anderer Gast']){const c=app.client();await c.call();await c.call('register',{name,password,registrationPin:'0427'});c.id=c.state.me.id;guests.push(c);}
 const [p,a,b]=guests;app.fixture({action:'election-complete'});await admin.call('present',{targetId:p.id});return{app,admin,p,a,b,runId:admin.state.livePresentation.runId};
}
test('Fragensperre: 30 Sekunden ab Anmeldung, Rücknahme frei, keine Verlängerung durch Fehlversuche, andere Gäste frei',async t=>{
 const {app,admin,a,b,runId}=await setup(t);await a.call('question-request',{runId});
 const next=a.state.livePresentation.questions.requestAvailableAtMs;assert.ok(next>Date.now()+28000&&next<=Date.now()+30000);
 const id=a.state.livePresentation.questions.queue[0].id;await a.call('question-cancel',{runId,questionId:id});assert.equal(a.state.livePresentation.questions.requestAvailableAtMs,next);
 for(let i=0;i<3;i++){await a.call('question-request',{runId,createdAt:0,requestAvailableAtMs:0},429);assert.ok(Number(a.lastResponse.headers.get('retry-after'))>0);await a.call();assert.equal(a.state.livePresentation.questions.requestAvailableAtMs,next);}
 await admin.call();assert.equal(admin.state.questionAudio.sequence,1);assert.equal(admin.state.livePresentation.questions.queue.length,0);
 await b.call('question-request',{runId});await admin.call();assert.equal(admin.state.questionAudio.sequence,2);
 app.fixture({action:'age-question-requests',userId:a.id});await a.call();assert.ok(a.state.livePresentation.questions.requestAvailableAtMs<Date.now());
 await a.call('question-request',{runId});assert.ok(a.state.livePresentation.questions.requestAvailableAtMs>next);await admin.call();assert.equal(admin.state.questionAudio.sequence,3);
});
test('Fragensperre: erneute Anmeldung, andere IP/Sitzung und Vortragswechsel umgehen sie nicht',async t=>{
 const {app,admin,p,a,runId}=await setup(t);await a.call('question-request',{runId});const next=a.state.livePresentation.questions.requestAvailableAtMs;const id=a.state.livePresentation.questions.queue[0].id;
 await a.call('question-cancel',{runId,questionId:id});await a.call('logout',{});await a.call('login',{name:'Fragender',password});assert.equal(a.state.livePresentation.questions.requestAvailableAtMs,next);await a.call('question-request',{runId},429);
 const other=app.client('203.0.113.42');await other.call();await other.call('login',{name:'Fragender',password});assert.equal(other.state.livePresentation.questions.requestAvailableAtMs,next);await other.call('question-request',{runId},429);
 await admin.call('present',{targetId:null});await admin.call('present',{targetId:p.id});const secondRun=admin.state.livePresentation.runId;assert.notEqual(secondRun,runId);
 await other.call('question-request',{runId:secondRun},429);await other.call();assert.equal(other.state.livePresentation.questions.requestAvailableAtMs,next);
 await admin.call('question-settings',{open:false});await admin.call('question-settings',{open:true});await other.call('question-request',{runId:secondRun},429);
});
test('Fragensperre: auch beantwortete/abgebrochene Fragen zählen; parallele Sitzungen erzeugen nach Ablauf nur eine Anfrage',async t=>{
 const {app,admin,p,a,runId}=await setup(t);await a.call('question-request',{runId});let id=a.state.livePresentation.questions.queue[0].id;
 await p.call('question-accept',{runId,questionId:id});await a.call('question-finish',{runId,questionId:id,result:'satisfied'});await a.call('question-request',{runId},429);
 const other=app.client();await other.call();await other.call('login',{name:'Fragender',password});app.fixture({action:'age-question-requests',userId:a.id});
 const results=await Promise.allSettled([a.call('question-request',{runId}),other.call('question-request',{runId})]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.find(r=>r.status==='rejected').reason.actual,409);
 await a.call();id=a.state.livePresentation.questions.queue[0].id;await p.call('question-accept',{runId,questionId:id});await admin.call('question-abort',{runId,questionId:id});await a.call('question-request',{runId},429);
 await admin.call();assert.equal(admin.state.questionAudio.sequence,2);
});

test('Ablehnung: nur Vortragender/Admin, keine Fragezählung/Timerpause, 60 Sekunden ab Ablehnung, kein weiterer Sound',async t=>{
 const {app,admin,p,a,b,runId}=await setup(t);await p.call();await p.call('timer',{runId,revision:p.state.livePresentation.timer.revision,command:'start'});const timer=p.state.livePresentation.timer;
 await a.call('question-request',{runId});const id=a.state.livePresentation.questions.queue[0].id,body={runId,questionId:id};
 await b.call('question-reject',body,403);await admin.call('question-reject',body,403,{headers:{'X-CSRF-Token':'wrong'}});await p.call('question-reject',body,403,{headers:{'X-CSRF-Token':'wrong'}});await p.call('question-reject',{...body,runId:'wrong'},409);
 // The original request is already older than 30s: rejection starts a fresh 60s.
 app.fixture({action:'age-question-requests',userId:a.id});await p.call('question-reject',body);assert.deepEqual(p.state.livePresentation.timer,timer);assert.equal(p.state.livePresentation.questions.queue.length,0);
 await a.call();const qs=a.state.livePresentation.questions;assert.ok(qs.requestAvailableAtMs>Date.now()+58000);assert.equal(qs.requestAvailableAtMs,qs.requestRejectedAtMs+60000);
 await a.call('question-request',{runId},429);assert.ok(Number(a.lastResponse.headers.get('retry-after'))>=58);await a.call('question-cancel',body,409);await p.call('question-reject',body,409);await p.call('question-accept',body,409);
 await a.call();assert.equal(a.state.livePresentation.questions.requestAvailableAtMs,qs.requestAvailableAtMs);
 await admin.call();assert.equal(admin.state.questionAudio.sequence,1);const stats=admin.state.adminUsers.find(u=>u.id===a.id).questions;assert.deepEqual(stats,[]);assert.deepEqual(admin.state.adminUsers.find(u=>u.id===p.id).questions,[]);
 await b.call('question-request',{runId});
 await a.call('logout',{});await a.call('login',{name:'Fragender',password});await a.call('question-request',{runId},429);
 await admin.call('present',{targetId:null});await admin.call('present',{targetId:p.id});const secondRun=admin.state.livePresentation.runId;await a.call('question-request',{runId:secondRun},429);
 app.fixture({action:'age-question-rejections',userId:a.id});await a.call('question-request',{runId:secondRun});
});

test('Ablehnung: Annahme/Rücknahme sind exklusiv; wartende Anfrage darf während einer anderen aktiven Frage abgelehnt werden',async t=>{
 const {admin,p,a,b,runId}=await setup(t);await a.call('question-request',{runId});const first=a.state.livePresentation.questions.queue[0].id;await b.call('question-request',{runId});const second=b.state.livePresentation.questions.queue.find(q=>q.askerId===b.id).id;
 await p.call('question-accept',{runId,questionId:first});const timer=p.state.livePresentation.timer;
 await p.call('question-reject',{runId,questionId:first},409);await p.call('question-reject',{runId,questionId:second});assert.equal(p.state.livePresentation.questions.active.id,first);assert.deepEqual(p.state.livePresentation.timer,timer);await b.call('question-request',{runId},429);
 await a.call('question-finish',{runId,questionId:first,result:'satisfied'});await admin.call();assert.equal(admin.state.adminUsers.find(u=>u.id===p.id).questions.answered,1);
});

test('Ablehnung und Rücknahme gleichzeitig: genau ein Abschluss, genau die passende Sperrzeit',async t=>{
 const {admin,p,a,runId}=await setup(t);await a.call('question-request',{runId});const id=a.state.livePresentation.questions.queue[0].id,body={runId,questionId:id};
 const results=await Promise.allSettled([p.call('question-reject',body),a.call('question-cancel',body)]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.find(r=>r.status==='rejected').reason.actual,409);
 await a.call();const qs=a.state.livePresentation.questions;assert.equal(qs.queue.length,0);
 if(results[0].status==='fulfilled'){assert.ok(qs.requestRejectedAtMs>0);assert.equal(qs.requestAvailableAtMs,qs.requestRejectedAtMs+60000);}else{assert.equal(qs.requestRejectedAtMs,0);assert.ok(qs.requestAvailableAtMs<=Date.now()+30000);}
 await admin.call();assert.equal(admin.state.questionAudio.sequence,1);
});
