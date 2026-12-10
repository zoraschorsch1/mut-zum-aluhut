import test from 'node:test';
import assert from 'node:assert/strict';
import {server,request} from './support.mjs';
import {wav} from './sound-support.mjs';
const password='Akustische Identitaet 2026!';
async function prepare(t){
 const app=await server({seedRecordings:false,seedPresentations:false});t.after(()=>app.close());
 const admin=app.client();await admin.call();await admin.call('setup',{name:'Zentrale',password});await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
 const guest=app.client();await guest.call();await guest.call('register',{name:'Alex',password,registrationPin:'0427',isPresenter:false});return{app,admin,guest};
}
async function upload(app,user,{data=wav(1,24000),version='',headers={}}={}){
 if(user.state.me&&!user.state.me.admin&&!user.state.recordingPhrases?.choice){const phrase=user.state.recordingPhrases.items[0];await user.call('recording-phrase',{phraseId:phrase.id,expectedId:'',generation:user.state.event.generation});}
 return request(app.url+'/upload.php',{method:'POST',headers:{Cookie:user.cookie,'Content-Type':'application/octet-stream','Content-Length':String(data.length),'X-CSRF-Token':user.state.csrf,'X-Upload-Kind':'player-recording','X-Event-Generation':String(user.state.event.generation),'X-Sound-Version':version,'X-Phrase-Id':user.state.recordingPhrases?.choice?.id||'',...headers},body:data});
}
const read=(app,user,s)=>request(`${app.url}/api.php?action=recording&id=${s.id}&version=${s.version}`,{headers:{Cookie:user.cookie}});

test('Gespeicherte Aufnahme: geschützte Byte-Ranges für native mobile Audiowiedergabe',async t=>{
 const{app,admin,guest}=await prepare(t),data=wav(1,24000);
 assert.equal((await upload(app,guest,{data})).status,200);await guest.call();const sound=guest.state.recording;
 const partial=(user,range,extra={})=>request(`${app.url}/api.php?action=recording&id=${sound.id}&version=${sound.version}`,{headers:{Cookie:user.cookie,Range:range,...extra}});
 for(const [range,start,end] of [['bytes=0-1',0,1],['bytes=44-',44,data.length-1],['bytes=-64',data.length-64,data.length-1],['bytes=0-9999999999999999999999',0,data.length-1],['bytes=-9999999999999999999999',0,data.length-1]]){
   const response=await partial(guest,range);assert.equal(response.status,206);
   assert.equal(response.headers.get('accept-ranges'),'bytes');assert.equal(response.headers.get('content-range'),`bytes ${start}-${end}/${data.length}`);
   assert.equal(response.headers.get('content-length'),String(end-start+1));assert.equal(response.headers.get('content-type'),'audio/wav');
   assert.match(response.headers.get('cache-control'),/private.*no-store/);assert.equal(response.headers.get('x-content-type-options'),'nosniff');
   assert.deepEqual(Buffer.from(await response.arrayBuffer()),data.subarray(start,end+1));
 }
 for(const range of ['bytes=-0',`bytes=${data.length}-`,'bytes=9999999999999999999999-','bytes=10-4']){
   const response=await partial(guest,range);assert.equal(response.status,416);assert.equal(response.headers.get('content-range'),`bytes */${data.length}`);assert.equal((await response.arrayBuffer()).byteLength,0);
 }
 for(const range of ['bytes=0-1,4-5','bytes=abc','items=0-1','bytes=-']){
   const response=await partial(guest,range);assert.equal(response.status,200);assert.deepEqual(Buffer.from(await response.arrayBuffer()),data);
 }
 assert.equal((await partial(guest,'bytes=0-1',{'If-Range':'"unknown-version"'})).status,200);
 assert.equal((await partial(admin,'bytes=0-1')).status,206);
 const other=app.client();await other.call();await other.call('register',{name:'Andere',password,registrationPin:'0427'});
 assert.equal((await partial(other,'bytes=0-1')).status,404);
 const anonymous=await partial({cookie:''},'bytes=0-1');assert.equal(anonymous.status,401);assert.equal(anonymous.headers.get('content-range'),null);
});

test('Aufnahme: Pflichtschritt nach Registrierung und Login, keine Spiel-/Bühnenprojektion, Admin ausgenommen',async t=>{
 const{app,admin,guest}=await prepare(t);
 assert.equal(guest.state.me.recordingRequired,true);assert.equal(guest.state.me.words,undefined);assert.equal(guest.state.participants,undefined);
 await guest.call('state&view=stage');assert.equal(guest.state.livePresentation,undefined);assert.equal(guest.state.me.recordingRequired,true);
 await guest.call('profile',{isPresenter:true,title:'Titel',description:'Text'},403);
 await guest.call('bingo',{marked:[]},403);await guest.call('election-vote',{},403);
 await guest.call('logout',{});await guest.call('login',{name:'Alex',password});assert.equal(guest.state.me.recordingRequired,true);
 await admin.call();assert.equal(admin.state.me.recordingRequired,undefined);assert.equal(admin.state.recordingUsers[0].recording_id,null);
 const res=await upload(app,guest);assert.equal(res.status,200,await res.clone().text());const done=await res.json();assert.equal(done.me.recordingRequired,undefined);assert.equal(done.recording.durationMs,1000);assert.equal(done.recording.enabled,true);assert.ok(done.participants);
 await admin.call();assert.equal(admin.state.recordingUsers[0].recording_id,done.recording.id);assert.equal(admin.state.questionAudio.recordings[0].durationMs,1000);
});
test('Aufnahme: Schutz gegen fremden Zugriff, CSRF, Admin-Upload und ungültige Daten',async t=>{
 const{app,admin,guest}=await prepare(t),anon=app.client();await anon.call();
 assert.equal((await upload(app,anon)).status,401);assert.equal((await upload(app,admin)).status,403);
 assert.equal((await upload(app,guest,{headers:{'X-CSRF-Token':'wrong'}})).status,403);
 assert.equal((await upload(app,guest,{headers:{'Sec-Fetch-Site':'cross-site'}})).status,403);
 assert.equal((await upload(app,guest,{headers:{'X-Event-Generation':'999'}})).status,409);
 for(const data of[Buffer.alloc(100),wav(5.001,24000),wav(1,8000),wav(.09,24000)])assert.ok([413,422].includes((await upload(app,guest,{data})).status));
 assert.equal((await upload(app,guest,{data:wav(5,24000)})).status,200);await guest.call();const s=guest.state.recording;
 const other=app.client();await other.call();await other.call('register',{name:'Andere',password,registrationPin:'0427'});
 assert.equal((await read(app,other,s)).status,404);assert.equal((await read(app,anon,s)).status,401);
 const r=await read(app,guest,s);assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'audio/wav');assert.match(r.headers.get('cache-control'),/private.*no-store/);assert.deepEqual(Buffer.from(await r.arrayBuffer()),wav(5,24000));assert.equal((await read(app,admin,s)).status,200);
 assert.equal(guest.state.questionAudio,undefined);await guest.call('recording-delete',{id:s.id,version:s.version},403);
});
test('Aufnahme: Ersetzen ist versioniert, Deaktivierung bleibt erhalten, Löschen fordert neue Aufnahme',async t=>{
 const{app,admin,guest}=await prepare(t);assert.equal((await upload(app,guest)).status,200);await guest.call();const s=guest.state.recording;
 await admin.call('recording-enabled',{id:s.id,version:s.version,expectedEnabled:true,enabled:false});
 await admin.call('recording-enabled',{id:s.id,version:s.version,expectedEnabled:true,enabled:true},409);
 assert.equal((await upload(app,guest,{version:'stale'})).status,409);
 assert.equal((await upload(app,guest,{version:s.version,data:wav(2,24000)})).status,200);await guest.call();const replacement=guest.state.recording;assert.equal(replacement.id,s.id);assert.notEqual(replacement.version,s.version);assert.equal(replacement.enabled,false);assert.equal(replacement.durationMs,2000);
 assert.equal((await read(app,admin,s)).status,404);
 await admin.call('recording-delete',{id:s.id,version:s.version},409);await admin.call('recording-delete',{id:s.id,version:replacement.version});await guest.call();assert.equal(guest.state.me.recordingRequired,true);
});
test('Aufnahme: Abendreset archiviert Namen, Bytes und Auswahl; neues gleichnamiges Konto bleibt getrennt; Komplettreset löscht',async t=>{
 const{app,admin,guest}=await prepare(t);assert.equal((await upload(app,guest)).status,200);await guest.call();const s=guest.state.recording;
 await admin.call('recording-enabled',{id:s.id,version:s.version,expectedEnabled:true,enabled:false});
 await admin.call('reset',{confirmation:'ZURÜCKSETZEN',password});
 const archived=admin.state.questionAudio.recordings[0];assert.equal(archived.archived,true);assert.equal(archived.ownerId,null);assert.equal(archived.name,'Alex');assert.equal(archived.enabled,false);assert.deepEqual(Buffer.from(await (await read(app,admin,s)).arrayBuffer()),wav(1,24000));
 await admin.call('registration',{open:true});const again=app.client();await again.call();await again.call('register',{name:'Alex',password,registrationPin:'0427'});assert.equal(again.state.me.recordingRequired,true);assert.equal((await read(app,again,s)).status,404);
 await admin.call('factory-reset',{confirmation:'ALLES LÖSCHEN',password});await admin.call('setup',{name:'Neue Zentrale',password});assert.deepEqual(admin.state.questionAudio.recordings,[]);
});
