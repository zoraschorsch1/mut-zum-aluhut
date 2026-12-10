import test from 'node:test';
import assert from 'node:assert/strict';
import {server,finishCeremony} from './support.mjs';
const password='Fragen Antworten & Farben 2026!';
async function setup(t){
 const app=await server();t.after(()=>app.close());const admin=app.client();await admin.call();await admin.call('setup',{name:'Zentrale',password});await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
 const guests=[];for(const name of ['Vortragender','Fragender','Zweiter Gast']){const c=app.client();await c.call();await c.call('register',{name,password,registrationPin:'0427'});c.id=c.state.me.id;guests.push(c);}
 app.fixture({action:'election-complete'});const [p,a,b]=guests;await admin.call('present',{targetId:p.id});const runId=admin.state.livePresentation.runId;
 const request=async(c=a)=>{app.fixture({action:'age-question-requests',userId:c.id});await c.call('question-request',{runId});return c.state.livePresentation.questions.queue.find(q=>q.askerId===c.id).id;};
 const accept=async(id)=>p.call('question-accept',{runId,questionId:id});
 return {app,admin,p,a,b,runId,request,accept};
}
test('Fragen: Warteschlange, Rücknahme, Rechte, CSRF, genau eine aktive Frage',async t=>{
 const {admin,p,a,b,runId,request,accept}=await setup(t);let id=await request();const second=await request(b);
 await a.call('question-request',{runId},409);await p.call('question-request',{runId},403);await admin.call('question-request',{runId},403);
 await b.call('question-cancel',{runId,questionId:id},403);await a.call('question-cancel',{runId,questionId:id});
 assert.equal(a.state.livePresentation.questions.queue.length,1);id=await request();
 await a.call('question-accept',{runId,questionId:id},403);await admin.call('question-accept',{runId,questionId:id},403,{headers:{'X-CSRF-Token':'wrong'}});
 await p.call('question-accept',{runId,questionId:id},403,{headers:{'X-CSRF-Token':'wrong'}});
 await accept(id);await p.call('question-accept',{runId,questionId:second},409);
 await a.call('question-cancel',{runId,questionId:id},409);await b.call('question-finish',{runId,questionId:id,result:'satisfied'},403);
 await a.call('question-abort',{runId,questionId:id},403);await a.call('question-finish',{runId,questionId:id,result:'cancelled'},422);
 await a.call('question-finish',{runId,questionId:id,result:'satisfied'});await a.call('question-finish',{runId,questionId:id,result:'satisfied'},409);
 await accept(second);await admin.call('question-abort',{runId,questionId:second});
});

test('Admin nimmt Fragen an und lehnt Wartende ab: Timer, Sperre und Statistik bleiben dem Vortragenden zugeordnet',async t=>{
 const {admin,p,a,b,runId,request}=await setup(t);
 await p.call();await p.call('timer',{runId,revision:p.state.livePresentation.timer.revision,command:'start'});
 const first=await request(),second=await request(b),body={runId,questionId:first};
 await admin.call('question-accept',body);assert.equal(admin.state.livePresentation.questions.active.id,first);
 const timer=admin.state.livePresentation.timer;assert.equal(timer.startedAtMs,null);
 await admin.call('question-accept',{runId,questionId:second},409);
 await b.call('question-reject',body,403);await admin.call('question-finish',{...body,result:'satisfied'},403);
 await admin.call('question-reject',{runId,questionId:second});assert.deepEqual(admin.state.livePresentation.timer,timer);
 assert.equal(admin.state.livePresentation.questions.active.id,first);assert.equal(admin.state.livePresentation.questions.queue.length,0);
 await b.call();const rejected=b.state.livePresentation.questions;
 assert.equal(rejected.requestAvailableAtMs,rejected.requestRejectedAtMs+60000);
 await b.call('question-request',{runId},429);
 await a.call('question-finish',{...body,result:'satisfied'});await admin.call();
 assert.notEqual(admin.state.livePresentation.timer.startedAtMs,null);
 assert.equal(admin.state.adminUsers.find(u=>u.id===p.id).questions.answered,1);
 assert.equal(admin.state.adminUsers.find(u=>u.id===p.id).questions.received,1);
 assert.equal(admin.state.adminUsers.find(u=>u.id===a.id).questions.asked,1);
 assert.deepEqual(admin.state.adminUsers.find(u=>u.id===admin.state.me.id).questions,[]);
 await admin.call('question-accept',body,409);await admin.call('question-reject',body,409);
 await admin.call('question-settings',{open:false});await admin.call('question-accept',body,409);
});

test('Admin und Vortragender gleichzeitig: genau eine Annahme und eine Timerpause',async t=>{
 const {admin,p,runId,request}=await setup(t);const id=await request();await p.call();const revision=p.state.livePresentation.timer.revision;
 const body={runId,questionId:id};const results=await Promise.allSettled([admin.call('question-accept',body),p.call('question-accept',body)]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.find(r=>r.status==='rejected').reason.actual,409);
 await admin.call();assert.equal(admin.state.livePresentation.questions.active.id,id);assert.equal(admin.state.livePresentation.timer.revision,revision+1);
});
test('Fragen: Timer pausiert atomar, Fortsetzen nur wenn zuvor laufend, Auswertung',async t=>{
 const {admin,p,a,b,runId,request,accept}=await setup(t);
 await p.call();let timer=p.state.livePresentation.timer;await p.call('timer',{runId,revision:timer.revision,command:'start'});
 const id=await request();await accept(id);timer=p.state.livePresentation.timer;
 assert.equal(timer.startedAtMs,null);assert.ok(timer.remainingMs<300000);
 for(const command of ['start','pause','reset','set'])await p.call('timer',{runId,revision:timer.revision,command,durationSeconds:60},409);
 await a.call('question-finish',{runId,questionId:id,result:'unsatisfied'});
 assert.notEqual(a.state.livePresentation.timer.startedAtMs,null);assert.equal(a.state.livePresentation.timer.remainingMs,timer.remainingMs);
 await p.call();await p.call('timer',{runId,revision:p.state.livePresentation.timer.revision,command:'pause'});
 const next=await request(b);await accept(next);await b.call('question-finish',{runId,questionId:next,result:'satisfied'});
 assert.equal(b.state.livePresentation.timer.startedAtMs,null);
 const aborted=await request();await accept(aborted);await admin.call('question-abort',{runId,questionId:aborted});
 const stats=admin.state.adminUsers.find(u=>u.id===p.id).questions;
 assert.equal(stats.answered,2);assert.equal(stats.satisfied,1);assert.equal(stats.unsatisfied,1);assert.equal(stats.aborted,1);assert.equal(stats.sessions,3);assert.ok(stats.durationMs>=0);
 assert.equal(admin.state.adminUsers.find(u=>u.id===a.id).questions.asked,2);assert.equal(admin.state.questionHistory.length,3);
});
test('Fragen: sechs Farben, nur aktiver Fragender, Folienbindung, Idempotenz und Löschen',async t=>{
 const {admin,p,a,b,runId,request,accept}=await setup(t);const id=await request();await accept(id);
 const body={runId,questionId:id,view:'landscape',slide:1,revision:p.state.livePresentation.revision,strokeId:'a'.repeat(32),color:'red',points:[[0,0],[1000,1000]]};
 await b.call('question-draw',body,403);await p.call('question-draw',body,403);await admin.call('question-draw',body,403);
 for(const [key,value]of [['color','purple'],['color','red" onload="x'],['view','portrait'],['points',[[0,0],[1001,0]]],['points',[[0,0],['5',4]]],['points',Array(257).fill([1,2])]])await a.call('question-draw',{...body,[key]:value},422);
 let index=0;for(const color of ['black','red','green','white','yellow','blue'])await a.call('question-draw',{...body,color,strokeId:String(++index).padStart(32,'0')});
 await a.call('question-draw',body);await a.call('question-draw',body);assert.equal(a.state.livePresentation.questions.strokes.length,7);
 await a.call('slide',{runId,revision:body.revision,slide:2},403);
 await p.call('slide',{runId,revision:body.revision,slide:2});await a.call('question-draw',body,409);
 assert.equal(p.state.livePresentation.questions.strokes.length,0);
 await p.call('slide',{runId,revision:p.state.livePresentation.revision,slide:1});assert.equal(p.state.livePresentation.questions.strokes.length,7);
 await a.call('question-finish',{runId,questionId:id,result:'satisfied'});assert.deepEqual(a.state.livePresentation.questions.strokes,[]);
 await a.call('question-draw',{...body,revision:p.state.livePresentation.revision},403);
});
test('Fragen: Vortragswechsel, Pause und Löschung verhindern hängende Fragen',async t=>{
 const {app,admin,p,a,b,runId,request,accept}=await setup(t);const id=await request();await accept(id);await request(b);
 await admin.call('present',{targetId:null});assert.equal(admin.state.livePresentation,null);
 await a.call('question-finish',{runId,questionId:id,result:'satisfied'},409);
 assert.equal(admin.state.adminUsers.find(u=>u.id===p.id).questions.aborted,1);
 await admin.call('present',{targetId:p.id});const run=admin.state.livePresentation.runId;app.fixture({action:'age-question-requests',userId:a.id});await a.call('question-request',{runId:run});const q=a.state.livePresentation.questions.queue[0].id;
 await p.call();await p.call('timer',{runId:run,revision:p.state.livePresentation.timer.revision,command:'start'});await p.call('question-accept',{runId:run,questionId:q});
 await admin.call('delete-user',{targetId:a.id,confirmName:'Fragender'});
 assert.equal(admin.state.livePresentation.questions.active,null);assert.notEqual(admin.state.livePresentation.timer.startedAtMs,null);
});
test('Fragen: Auflösung friert Statistiken ein, Reset löscht neue Tabellen mit',async t=>{
 const {app,admin,p,a,runId,request,accept}=await setup(t);let id=await request();await accept(id);await a.call('question-finish',{runId,questionId:id,result:'satisfied'});
 id=await request();await accept(id);await admin.call('certificate-settings',{president2Name:'Zweites Amt'});await admin.call('reveal',{confirmation:'AUFLÖSEN'});await finishCeremony(admin);
 const stats=admin.state.results.find(u=>u.id===p.id).questions;assert.equal(stats.answered,1);assert.equal(stats.aborted,1);assert.equal(app.fixture({action:'certificate-data',id:p.id}).questions.answered,1);assert.equal(app.fixture({action:'certificate-data',id:a.id}).questions.asked,2);assert.equal(admin.state.results.find(u=>u.id===a.id).questions.asked,2);
 await a.call('question-finish',{runId,questionId:id,result:'satisfied'},409);
 await admin.call('reset',{confirmation:'ZURÜCKSETZEN',password});assert.equal(admin.state.questionHistory.length,0);
});

test('Fragen: globaler Admin-Schalter beendet aktive Fragen, sperrt API und wird beim Reset geöffnet',async t=>{
 const {admin,p,a,b,runId,request,accept}=await setup(t);
 await a.call('question-settings',{open:false},403);await admin.call('question-settings',{open:'false'},422);
 await p.call();await p.call('timer',{runId,revision:p.state.livePresentation.timer.revision,command:'start'});
 const id=await request();await accept(id);await request(b);
 const draw={runId,questionId:id,view:'landscape',slide:1,revision:p.state.livePresentation.revision,strokeId:'c'.repeat(32),color:'green',points:[[0,0],[1000,1000]]};await a.call('question-draw',draw);
 await admin.call('question-settings',{open:false});assert.equal(admin.state.event.questionsOpen,false);assert.equal(admin.state.livePresentation.questions.enabled,false);assert.equal(admin.state.livePresentation.questions.active,null);assert.deepEqual(admin.state.livePresentation.questions.queue,[]);assert.deepEqual(admin.state.livePresentation.questions.strokes,[]);assert.notEqual(admin.state.livePresentation.timer.startedAtMs,null);
 await a.call('question-request',{runId},409);await a.call('question-draw',draw,409);await p.call('question-accept',{runId,questionId:id},409);
 assert.equal(admin.state.adminUsers.find(u=>u.id===p.id).questions.aborted,1);
 await admin.call('question-settings',{open:true});await request();
 await admin.call('question-settings',{open:false});await admin.call('reset',{confirmation:'ZURÜCKSETZEN',password});assert.equal(admin.state.event.questionsOpen,true);
});

test('Fragen: konkurrierende Annahmen bleiben konsistent',async t=>{
 const {p,a,b,runId,request}=await setup(t);const one=await request();const two=await request(b);
 // Simultaneous requests must not create two accepted questions.
 // Both calls deliberately start before either is awaited; exactly one can be accepted.
 const results=await Promise.allSettled([p.call('question-accept',{runId,questionId:one}),p.call('question-accept',{runId,questionId:two})]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.find(r=>r.status==='rejected').reason.actual,409);
 await p.call();assert.ok([one,two].includes(p.state.livePresentation.questions.active.id));assert.equal(p.state.livePresentation.questions.queue.length,1);assert.equal(p.state.livePresentation.timer.startedAtMs,null);
});

test('Urkunde: getrennte Fragedauern, feste Snapshots und ältere Bestände',async t=>{
 const {app,admin,p,a,b,runId,request,accept}=await setup(t);const ids=[];
 for(const [asker,durationMs]of [[a,120000],[a,300000],[b,300000]]){
  const id=await request(asker);ids.push(id);await accept(id);await asker.call('question-finish',{runId,questionId:id,result:'satisfied'});app.fixture({action:'question-duration',id,durationMs});
 }
 await admin.call('certificate-settings',{president2Name:'Zweites Amt'});await admin.call('reveal',{confirmation:'AUFLÖSEN'});await finishCeremony(admin);
 const cert=c=>app.fixture({action:'certificate-data',id:c.id}).questions;
 assert.equal(cert(a).askedDurationMs,420000);assert.equal(cert(b).askedDurationMs,300000);assert.equal(cert(p).durationMs,720000);assert.equal(cert(p).received,3);assert.equal(cert(a).durationMs,0);
 app.fixture({action:'question-duration',id:ids[0],durationMs:999999});assert.equal(cert(a).askedDurationMs,420000,'Existing new snapshots remain frozen');
 app.fixture({action:'question-duration',id:ids[0],durationMs:120000});app.fixture({action:'legacy-question-snapshot'});assert.equal(cert(a).askedDurationMs,420000,'Recover old asking-side total from retained completed history');
 app.fixture({action:'remove-question-history',id:ids[0]});assert.equal(cert(a).askedDurationMs,null,'Missing history must not be presented as zero minutes');assert.equal(cert(p).durationMs,720000,'Receiving-side snapshot is unchanged');
});
