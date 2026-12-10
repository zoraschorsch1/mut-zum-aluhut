import test from 'node:test';
import assert from 'node:assert/strict';
import {server,request} from './support.mjs';
const password='Timer und Freigaben 2026!',registrationPin='0427';
async function prepare(t){
 const app=await server({seedPresentations:false});t.after(()=>app.close());const admin=app.client(),speaker=app.client(),viewer=app.client();
 await admin.call();await admin.call('setup',{name:'Admin',password});await admin.call('registration-pin',{registrationPin});await admin.call('registration',{open:true});
 for(const [c,name,isPresenter] of [[speaker,'Vortrag',true],[viewer,'Publikum',false]]){await c.call();await c.call('register',{name,password,registrationPin,isPresenter});}
 app.fixture({action:'presentation-ready',id:speaker.state.me.id});
 app.fixture({action:'election-complete'});
 return {app,admin,speaker,viewer};
}
function command(c,kind,extra={}){const live=c.state.livePresentation;return {runId:live.runId,revision:live.timer.revision,command:kind,...extra};}
async function upload(app,c){const body='%PDF-1.4\nTest';return request(app.url+'/upload.php',{method:'POST',headers:{Cookie:c.cookie,'X-CSRF-Token':c.state.csrf,'Content-Type':'application/octet-stream','Content-Length':String(Buffer.byteLength(body)),'X-File-Type':'pdf'},body});}

test('Timer: Rechte, Eingaben, CSRF, Start/Pause/Reset, Überzeit und getrennte Folienrevision',async t=>{
 const {app,admin,speaker,viewer}=await prepare(t);
 await speaker.call('timer',{command:'start',runId:'none',revision:1},403);
 await admin.call('present',{targetId:speaker.state.me.id});await speaker.call();await viewer.call();
 const original=speaker.state.livePresentation;
 assert.deepEqual(original.timer,{durationSeconds:300,remainingMs:300000,startedAtMs:null,revision:1});
 assert.ok(Math.abs(Number(speaker.lastResponse.headers.get('x-server-time-ms'))-Date.now())<5000);
 await viewer.call('timer',command(speaker,'start'),403);
 await speaker.call('timer',command(speaker,'start'),403,{headers:{'X-CSRF-Token':'wrong'}});
 for(const durationSeconds of [null,'180',true,-1,0,59,61,90,60.5,901,960])await speaker.call('timer',command(speaker,'set',{durationSeconds}),422);
 for(let minutes=1;minutes<=15;minutes++){
  await speaker.call('timer',command(speaker,'set',{durationSeconds:minutes*60}));
  assert.equal(speaker.state.livePresentation.timer.durationSeconds,minutes*60);
  assert.equal(speaker.state.livePresentation.timer.remainingMs,minutes*60000);
 }
 await speaker.call('timer',command(speaker,'invalid'),422);
 await speaker.call('timer',command(speaker,'set',{durationSeconds:180}));
 const stale=command(speaker,'start');await speaker.call('timer',stale);await speaker.call('timer',stale,409);
 await speaker.call('timer',command(speaker,'set',{durationSeconds:480}),409);
 assert.ok(speaker.state.livePresentation.timer.startedAtMs>0);
 assert.equal(speaker.state.livePresentation.revision,original.revision);
 const timer=speaker.state.livePresentation.timer;
 await speaker.call('slide',{runId:original.runId,revision:original.revision,slide:2});
 assert.deepEqual(speaker.state.livePresentation.timer,timer);
 app.fixture({action:'timer-age',milliseconds:190000});
 await speaker.call('timer',command(speaker,'pause'));
 assert.ok(speaker.state.livePresentation.timer.remainingMs<0);
 assert.equal(speaker.state.livePresentation.timer.startedAtMs,null);
 const paused=speaker.state.livePresentation.timer;await speaker.call();assert.deepEqual(speaker.state.livePresentation.timer,paused);
 const stage=await request(app.url+'/api.php?action=state&view=stage',{headers:{Cookie:viewer.cookie}});
 assert.deepEqual((await stage.json()).livePresentation.timer,paused);
 await admin.call();await admin.call('timer',command(admin,'reset'));
 assert.equal(admin.state.livePresentation.timer.remainingMs,180000);
 assert.equal(admin.state.livePresentation.slide,2);
 await speaker.call();await speaker.call('timer',command(speaker,'start'));assert.ok(speaker.state.livePresentation.timer.startedAtMs>0);
});

test('Timer: bestehender Live-Vortrag migriert ohne Unterbrechung; Wechsel, Auflösung und Reset sperren alte Befehle',async t=>{
 const {app,admin,speaker}=await prepare(t);
 await admin.call('present',{targetId:speaker.state.me.id});await speaker.call();
 await speaker.call('slide',{runId:speaker.state.livePresentation.runId,revision:1,slide:2});const old=speaker.state.livePresentation;
 app.fixture({action:'legacy-timer'});await speaker.call();
 assert.equal(speaker.state.livePresentation.runId,old.runId);assert.equal(speaker.state.livePresentation.slide,2);assert.equal(speaker.state.livePresentation.timer.remainingMs,300000);
 const stale=command(speaker,'start');
 await admin.call('present',{targetId:null});assert.equal(app.fixture({action:'timer-inspect'}).count,0);await speaker.call('timer',stale,403);
 await admin.call('present',{targetId:speaker.state.me.id});await speaker.call('timer',stale,409);
 await admin.call('reveal',{confirmation:'AUFLÖSEN'});await speaker.call('timer',stale,403);
 await admin.call('reset',{confirmation:'ZURÜCKSETZEN',password});assert.equal(app.fixture({action:'timer-inspect'}).count,0);
});

test('Globale Freigaben: nur Admin; Texte/Uploads unabhängig, auch direkte Endpunkte; Reset öffnet beide',async t=>{
 const {app,admin,speaker,viewer}=await prepare(t);await speaker.call();
 const profile={isPresenter:true,title:speaker.state.me.presentation.title,description:speaker.state.me.presentation.description};
 await viewer.call('presentation-access',{kind:'profile',open:false},403);
 await admin.call('presentation-access',{kind:'profile',open:false},403,{headers:{'X-CSRF-Token':'bad'}});
 await admin.call('presentation-access',{kind:'other',open:false},422);
 await admin.call('presentation-access',{kind:'profile',open:0},422);
 await admin.call('presentation-access',{kind:'profile',open:false});
 assert.equal(admin.state.event.profileEditingOpen,false);assert.equal(admin.state.event.uploadsOpen,true);
 await speaker.call('profile',{...profile,title:'Verbotener Titel'},409);await speaker.call('profile',{...profile,description:'Verbotener Text'},409);
 await speaker.call('profile',{...profile,isPresenter:false});await speaker.call('profile',profile);
 assert.equal((await upload(app,speaker)).status,200);
 await admin.call('presentation-access',{kind:'profile',open:true});await admin.call('presentation-access',{kind:'uploads',open:false});
 await speaker.call('profile',{...profile,title:'Erlaubter Titel'});
 assert.equal((await upload(app,speaker)).status,409);
 const page=await request(app.url+'/presentation-upload',{headers:{Cookie:speaker.cookie}});assert.equal(page.status,409);assert.match(await page.text(),/Admin hat Datei-Uploads gesperrt/);
 await admin.call('presentation-access',{kind:'uploads',open:true});
 app.fixture({action:'presentation-ready',id:speaker.state.me.id});assert.equal((await upload(app,speaker)).status,200);
 await admin.call('presentation-access',{kind:'profile',open:false});await admin.call('presentation-access',{kind:'uploads',open:false});
 await admin.call('reset',{confirmation:'ZURÜCKSETZEN',password});assert.equal(admin.state.event.profileEditingOpen,true);assert.equal(admin.state.event.uploadsOpen,true);
});
