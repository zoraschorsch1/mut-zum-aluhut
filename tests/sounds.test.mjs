import test from 'node:test';
import assert from 'node:assert/strict';
import {server,request} from './support.mjs';
import {wav,mp3,soundUpload,soundRead} from './sound-support.mjs';
const password='Sound Bibliothek 2026!';
async function prepare(t){const app=await server();t.after(()=>app.close());const admin=app.client();await admin.call();await admin.call('setup',{name:'Zentrale',password});await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});const guest=app.client();await guest.call();await guest.call('register',{name:'Gast',password,registrationPin:'0427'});return{app,admin,guest};}
test('Sounds: private Admin-Bibliothek, zehn Plätze, Rohdatenabruf, Ersetzen und Löschen',async t=>{
 const {app,admin,guest}=await prepare(t),anon=app.client();await anon.call();
 assert.equal((await soundUpload(app,anon)).status,401);assert.equal((await soundUpload(app,guest)).status,403);
 assert.equal((await soundUpload(app,admin,{headers:{'X-CSRF-Token':'wrong'}})).status,403);
 assert.equal((await soundUpload(app,admin,{headers:{'Sec-Fetch-Site':'cross-site'}})).status,403);
 for(let slot=1;slot<=10;slot++)assert.equal((await soundUpload(app,admin,{slot})).status,200);
 await admin.call();const sounds=admin.state.questionAudio.sounds;assert.equal(sounds.length,10);assert.equal(sounds[0].durationMs,250);assert.equal(sounds[0].data,undefined);
 assert.equal((await soundUpload(app,admin,{slot:'11'})).status,422);assert.equal((await soundUpload(app,admin,{slot:'../1'})).status,422);
 const response=await soundRead(app,admin,sounds[0]);assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'audio/wav');assert.match(response.headers.get('cache-control'),/private.*no-store/);assert.deepEqual(Buffer.from(await response.arrayBuffer()),wav());
 assert.equal((await soundRead(app,guest,sounds[0])).status,403);assert.equal((await soundRead(app,anon,sounds[0])).status,401);
 await guest.call();assert.equal(guest.state.questionAudio,undefined);await guest.call('state&view=stage');assert.equal(guest.state.questionAudio,undefined);
 await admin.call('state&view=stage');assert.equal(admin.state.questionAudio.sounds.length,10);assert.equal(admin.state.adminUsers,undefined);
 assert.equal((await soundUpload(app,admin,{version:'wrong'})).status,409);
 assert.equal((await soundUpload(app,admin,{version:sounds[0].version,data:mp3(),format:'mp3'})).status,200);
 assert.equal((await soundRead(app,admin,sounds[0])).status,404);await admin.call();assert.equal(admin.state.questionAudio.sounds[0].format,'mp3');
 await guest.call('sound-delete',{slot:'1',version:admin.state.questionAudio.sounds[0].version},403);
 await admin.call('sound-delete',{slot:'1',version:sounds[0].version},409);
 await admin.call('sound-delete',{slot:'1',version:admin.state.questionAudio.sounds[0].version});assert.equal(admin.state.questionAudio.sounds.length,9);
});
test('Sounds: Dateitypen, Grenzen, Metadaten und Fehler verändern keine vorhandenen Sounds',async t=>{
 const {app,admin}=await prepare(t);assert.equal((await soundUpload(app,admin)).status,200);await admin.call();const original=admin.state.questionAudio.sounds[0];
 for(const options of [{data:Buffer.from('<html>test</html>')},{data:wav(),format:'mp3'},{data:mp3(),format:'wav'},{data:wav(16)},{data:mp3(600),format:'mp3'},{data:Buffer.alloc(3145729)},{data:wav().subarray(0,43)},{data:Buffer.from('ID3\x04\x00\x00\x7f\x7f\x7f\x7f'),format:'mp3'}]){
  const response=await soundUpload(app,admin,{...options,version:original.version});assert.ok([413,422].includes(response.status),String(response.status));
 }
 await admin.call();assert.equal(admin.state.questionAudio.sounds[0].version,original.version);
 const id3=Buffer.from([73,68,51,4,0,0,0,0,0,4,65,66,67,68]);
 assert.equal((await soundUpload(app,admin,{slot:'2',data:Buffer.concat([id3,mp3()]),format:'mp3'})).status,200);await admin.call();const response=await soundRead(app,admin,admin.state.questionAudio.sounds[1]);assert.deepEqual(Buffer.from(await response.arrayBuffer()),mp3());
 assert.equal((await request(app.url+'/upload.php',{headers:{Cookie:admin.cookie,'X-Upload-Kind':'question-sound'}})).status,405);
});
test('Sounds: Abendreset behält alle Dateien, löscht Ereignisse; Komplettreset löscht auch die Bibliothek',async t=>{
 const {app,admin,guest}=await prepare(t);const asker=app.client();await asker.call();await asker.call('register',{name:'Fragender',password,registrationPin:'0427'});
 app.fixture({action:'election-complete'});await admin.call('present',{targetId:guest.state.me.id});const runId=admin.state.livePresentation.runId;
 for(let slot=1;slot<=10;slot++)assert.equal((await soundUpload(app,admin,{slot})).status,200);
 await admin.call();
 for(const sound of admin.state.questionAudio.sounds.filter(s=>s.slot>3))await admin.call('sound-enabled',{slot:String(sound.slot),version:sound.version,enabled:false,expectedEnabled:true});
 const sounds=admin.state.questionAudio.sounds,sound=sounds[0],generation=admin.state.event.generation;
 assert.equal(sounds.filter(s=>s.enabled).length,3);
 await asker.call('question-request',{runId});await admin.call();assert.equal(admin.state.questionAudio.sequence,1);assert.equal(admin.state.questionAudio.events[0].runId,runId);
 await asker.call('question-request',{runId},409);await admin.call();assert.equal(admin.state.questionAudio.sequence,1);
 const q=asker.state.livePresentation.questions.queue[0];await asker.call('question-cancel',{runId,questionId:q.id});await admin.call();assert.equal(admin.state.questionAudio.events.length,1);
 app.fixture({action:'age-question-requests',userId:asker.state.me.id});await asker.call('question-request',{runId});await admin.call();assert.equal(admin.state.questionAudio.sequence,2);
 const recordings=admin.state.questionAudio.recordings.map(s=>({...s,ownerId:null,archived:true}));
 await admin.call('reset',{confirmation:'ZURÜCKSETZEN',password});assert.deepEqual(admin.state.questionAudio,{sounds,recordings,events:[],sequence:0});
 for(const retained of sounds){const response=await soundRead(app,admin,retained);assert.equal(response.status,200);assert.deepEqual(Buffer.from(await response.arrayBuffer()),wav());}
 assert.equal((await soundUpload(app,admin,{version:sound.version,headers:{'X-Event-Generation':String(generation)}})).status,409);
 await admin.call('factory-reset',{confirmation:'ALLES LÖSCHEN',password});assert.equal((await soundRead(app,admin,sound)).status,401);
 await admin.call('setup',{name:'Neue Zentrale',password});assert.deepEqual(admin.state.questionAudio,{sounds:[],recordings:[],events:[],sequence:0});assert.equal((await soundRead(app,admin,sound)).status,404);
});

test('Sounds: SSH-Abendreset behält Audiodaten, SSH-Komplettreset entfernt sie',async t=>{
 const {app,admin}=await prepare(t);assert.equal((await soundUpload(app,admin)).status,200);await admin.call();
 await admin.call('sound-enabled',{slot:'1',version:admin.state.questionAudio.sounds[0].version,enabled:false,expectedEnabled:true});const sound=admin.state.questionAudio.sounds[0];
 const recordings=admin.state.questionAudio.recordings.map(s=>({...s,ownerId:null,archived:true}));
 const evening=app.reset(['evening'],'ABEND ZURÜCKSETZEN\n');assert.equal(evening.status,0,evening.stderr);assert.match(evening.stdout,/Soundbibliothek bleiben erhalten/);
 await admin.call();await admin.call('login',{name:'Zentrale',password});assert.deepEqual(admin.state.questionAudio,{sounds:[sound],recordings,events:[],sequence:0});
 const response=await soundRead(app,admin,sound);assert.equal(response.status,200);assert.deepEqual(Buffer.from(await response.arrayBuffer()),wav());
 const all=app.reset(['all'],'ALLES LÖSCHEN\n');assert.equal(all.status,0,all.stderr);
 await admin.call();await admin.call('setup',{name:'Neue Zentrale',password});assert.deepEqual(admin.state.questionAudio,{sounds:[],recordings:[],events:[],sequence:0});assert.equal((await soundRead(app,admin,sound)).status,404);
});

test('Sounds: aktive Auswahl schützt Rechte und Versionen; Ersetzen behält Status, neuer Platz ist aktiv',async t=>{
 const {app,admin,guest}=await prepare(t);assert.equal((await soundUpload(app,admin)).status,200);await admin.call();const original=admin.state.questionAudio.sounds[0];assert.equal(original.enabled,true);
 app.fixture({action:'legacy-sound-library'});await admin.call();assert.deepEqual(admin.state.questionAudio.sounds[0],original);
 const body={slot:'1',version:original.version,enabled:false,expectedEnabled:true};
 await guest.call('sound-enabled',body,403);await admin.call('sound-enabled',body,403,{headers:{'X-CSRF-Token':'wrong'}});
 await admin.call('sound-enabled',{...body,enabled:'false'},422);await admin.call('sound-enabled',{...body,expectedEnabled:0},422);
 await admin.call('sound-enabled',{...body,version:'wrong'},409);await admin.call('sound-enabled',body);
 assert.deepEqual(admin.state.questionAudio.sounds[0],{...original,enabled:false});await admin.call('sound-enabled',body,409);
 const before=await soundRead(app,admin,original);assert.deepEqual(Buffer.from(await before.arrayBuffer()),wav());
 assert.equal((await soundUpload(app,admin,{version:original.version,data:wav(0.4)})).status,200);await admin.call();const replacement=admin.state.questionAudio.sounds[0];assert.equal(replacement.enabled,false);assert.notEqual(replacement.version,original.version);
 await admin.call('sound-enabled',{slot:'1',version:original.version,enabled:true,expectedEnabled:false},409);
 await admin.call('sound-delete',{slot:'1',version:replacement.version});assert.equal((await soundUpload(app,admin)).status,200);await admin.call();assert.equal(admin.state.questionAudio.sounds[0].enabled,true);
});
