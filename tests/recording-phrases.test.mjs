import test from 'node:test';import assert from 'node:assert/strict';import {server,request}from'./support.mjs';import{wav}from'./sound-support.mjs';
const password='Eindeutige Wortmeldung 2026!';
async function setup(t){const app=await server({seedRecordings:false});t.after(()=>app.close());const admin=app.client();await admin.call();await admin.call('setup',{name:'Admin',password});await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});const players=[];for(const name of['Alex','Mira']){const c=app.client();await c.call();await c.call('register',{name,password,registrationPin:'0427'});players.push(c);}return{app,admin,a:players[0],b:players[1]};}
const choice=(c,id,expected='',status=200)=>c.call('recording-phrase',{phraseId:id,expectedId:expected,generation:c.state.event.generation},status);
test('Satzwahl: atomare exklusive Reservierung, freie Projektion, Sitzungswechsel und Wechsel geben alten Satz frei',async t=>{
 const{admin,a,b}=await setup(t);const id=a.state.recordingPhrases.items[0].id;
 const results=await Promise.allSettled([choice(a,id),choice(b,id)]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.find(r=>r.status==='rejected').reason.actual,409);
 await a.call();await b.call();const winner=a.state.recordingPhrases.choice?a:b,other=winner===a?b:a;assert.equal(other.state.recordingPhrases.items.some(p=>p.id===id),false);assert.equal(other.state.recordingPhrases.items.some(p=>'ownerName'in p),false);
 const name=winner.state.me.name;await winner.call('logout',{});await winner.call('login',{name,password});assert.equal(winner.state.recordingPhrases.choice.id,id);
 const next=winner.state.recordingPhrases.items.find(p=>p.id!==id).id;await choice(winner,next,id);await choice(other,id);await choice(winner,id,'',409);
 await admin.call();assert.equal(admin.state.recordingPhrases.items.filter(p=>p.ownerId).length,2);
});
test('Satzliste: Admin/CSRF, doppelte Sätze, reservierte Änderungen, konkurrierende Listen; Ergänzung bei erschöpftem Pool',async t=>{
 const{admin,a,b}=await setup(t);const list=admin.state.recordingPhrases;await a.call('recording-phrases',{version:list.version,terms:['Ein Satz?']},403);
 await admin.call('recording-phrases',{version:list.version,terms:['Ein Satz?']},403,{headers:{'X-CSRF-Token':'wrong'}});
 await admin.call('recording-phrases',{version:list.version,terms:['Ein Satz?','ein satz?']},422);
 await admin.call('recording-phrases',{version:list.version,terms:['Ein Satz?']});await a.call();await b.call();const id=a.state.recordingPhrases.items[0].id;await choice(a,id);await b.call();assert.equal(b.state.recordingPhrases.items.length,0);
 await admin.call('recording-phrases',{version:admin.state.recordingPhrases.version,terms:['Ein neuer Satz?']},409);
 await admin.call('recording-phrases',{version:admin.state.recordingPhrases.version,terms:['Ein Satz?','Ein weiterer Satz?']});await b.call();assert.equal(b.state.recordingPhrases.items.length,1);
 await admin.call('recording-phrases',{version:list.version,terms:['Veraltet?']},409);
});
test('Satzbindung: Upload benötigt aktuelle Reservierung, bestätigter Satz bleibt fest, Reset gibt Auswahl frei und erhält Pool',async t=>{
 const{app,admin,a}=await setup(t),data=wav(1,24000);
 const upload=id=>request(app.url+'/upload.php',{method:'POST',headers:{Cookie:a.cookie,'Content-Type':'application/octet-stream','Content-Length':String(data.length),'X-CSRF-Token':a.state.csrf,'X-Upload-Kind':'player-recording','X-Event-Generation':String(a.state.event.generation),'X-Sound-Version':'','X-Phrase-Id':id},body:data});
 const id=a.state.recordingPhrases.items[0].id;assert.equal((await upload(id)).status,409);await choice(a,id);assert.equal((await upload('wrong')).status,409);assert.equal((await upload(id)).status,200);await a.call();
 await choice(a,a.state.recordingPhrases.items.find(p=>p.id!==id).id,id,409);
 await admin.call();const items=admin.state.recordingPhrases.items;await admin.call('reset',{confirmation:'ZURÜCKSETZEN',password});assert.equal(admin.state.recordingPhrases.items.length,items.length);assert.equal(admin.state.recordingPhrases.items.filter(p=>p.ownerId).length,0);assert.equal(admin.state.questionAudio.recordings.length,1);
 await admin.call('factory-reset',{confirmation:'ALLES LÖSCHEN',password});await admin.call('setup',{name:'Admin neu',password});assert.equal(admin.state.recordingPhrases.items.length,20);
});
test('Aufnahme-Einstellungen: 1–30 Sekunden serverseitig, gespeicherte Sounds bleiben; global aus hebt nur Aufnahme-Pflicht auf',async t=>{
 const{app,admin,a,b}=await setup(t);const id=a.state.recordingPhrases.items[0].id;await choice(a,id);
 const settings=async(maxSeconds,enabled,status=200)=>admin.call('recording-phrases',{version:admin.state.recordingPhrases.version,terms:admin.state.recordingPhrases.items.map(p=>p.text),maxSeconds,enabled},status);
 const upload=(seconds,version='')=>{const data=wav(seconds,24000);return request(app.url+'/upload.php',{method:'POST',headers:{Cookie:a.cookie,'Content-Type':'application/octet-stream','Content-Length':String(data.length),'X-CSRF-Token':a.state.csrf,'X-Upload-Kind':'player-recording','X-Event-Generation':String(a.state.event.generation),'X-Sound-Version':version,'X-Phrase-Id':id},body:data});};
 for(const seconds of[0,31,1.5,'5'])await settings(seconds,true,422);await settings(30,'false',422);
 await settings(30,true);assert.equal((await upload(30)).status,200);await a.call();const saved=a.state.recording;assert.equal(saved.durationMs,30000);
 await settings(1,true);assert.equal((await upload(1.001,saved.version)).status,422);await a.call();assert.equal(a.state.recording.version,saved.version);
 await settings(1,false);await b.call();assert.equal(b.state.me.recordingRequired,undefined);await b.call('bingo',{index:0,marked:true});await choice(b,b.state.recordingPhrases.items[0].id,'',403);assert.equal((await upload(1,saved.version)).status,403);
 const read=await request(`${app.url}/api.php?action=recording&id=${saved.id}&version=${saved.version}`,{headers:{Cookie:admin.cookie}});assert.equal(read.status,200);assert.deepEqual(Buffer.from(await read.arrayBuffer()),wav(30,24000));await admin.call();assert.equal(admin.state.questionAudio.recordings[0].enabled,true);
 await settings(1,true);await b.call();assert.equal(b.state.me.recordingRequired,true);assert.equal((await upload(1,saved.version)).status,200);
 await admin.call('reset',{confirmation:'ZURÜCKSETZEN',password});assert.equal(admin.state.recordingPhrases.maxSeconds,1);assert.equal(admin.state.recordingPhrases.enabled,true);
 await admin.call('factory-reset',{confirmation:'ALLES LÖSCHEN',password});await admin.call('setup',{name:'Admin neu',password});assert.equal(admin.state.recordingPhrases.maxSeconds,5);assert.equal(admin.state.recordingPhrases.enabled,true);
});
