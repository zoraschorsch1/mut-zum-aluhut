import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {server,request,finishCeremony,root} from './support.mjs';
const password='Die geheime Moderatorwahl 2026!';
async function prepare(t,names=['Adele','Berta','Carlo','Dora']){
  const app=await server();t.after(()=>app.close());
  const admin=app.client();await admin.call();await admin.call('setup',{name:'Zentrale',password});
  await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
  const guests=[];
  for(const name of names){const c=app.client();await c.call();await c.call('register',{name,password,registrationPin:'0427'});c.id=c.state.me.id;guests.push(c);}
  await admin.call('certificate-settings',{president2Name:'Anna Präsidentin'});
  return {app,admin,guests};
}
const start=a=>a.call('election-start',{confirmation:'WAHL STARTEN'});
const ballot=e=>({electionId:e.id,round:e.round});
const vote=(c,e,target,status=200)=>c.call('election-vote',{...ballot(e),candidateId:target.id},status);
const close=(a,e,status=200)=>a.call('election-close',{...ballot(e),confirmation:'RUNDE SCHLIESSEN'},status);
async function pdf(app,c,status=200,path='/certificate'){
  const r=await request(app.url+path,{headers:c?{Cookie:c.cookie}:{}});
  assert.equal(r.status,status,await (status===200?Promise.resolve(''):r.clone().text()));return r;
}

test('Wahl: Wählbarkeit ist standardmäßig aktiv; ausgeschlossene Gäste stimmen weiterhin ab; Stimmen bleiben ohne Wählerzuordnung',async t=>{
  const {app,admin,guests:[a,b,c,d]}=await prepare(t);
  assert.ok(admin.state.adminUsers.filter(u=>!u.admin).every(u=>u.moderatorEligible));
  await admin.call('election-eligibility',{targetId:d.id,eligible:false});
  await start(admin);const el=admin.state.election;
  assert.equal(el.total,4);assert.deepEqual(new Set(el.candidates.map(c=>c.id)),new Set([a.id,b.id,c.id]));
  await vote(d,el,a);await d.call();assert.equal(d.state.election.hasVoted,true);
  assert.equal(d.state.participants,undefined);assert.equal(d.state.me.words,undefined);
  assert.equal(d.state.election.votes,undefined);assert.equal(d.state.election.people,undefined);
  const stage=app.client();stage.cookie=admin.cookie;await stage.call('state&view=stage');
  assert.equal(stage.state.election.voted,1);assert.equal(stage.state.election.remaining,3);assert.equal(stage.state.adminUsers,undefined);
  await vote(a,el,b);await vote(b,el,a);await vote(c,el,a);
  assert.equal(c.state.election.status,'complete');assert.equal(c.state.election.winner.id,a.id);
  assert.ok(c.state.participants);await c.call('bingo',{index:0,marked:true});
  await admin.call('election-eligibility',{targetId:d.id,eligible:true},409);
});

test('Wahl: Rollen, CSRF, Selbstwahl, doppelte und veraltete Stimmen, Spiel- und Uploadsperre',async t=>{
  const {app,admin,guests:[a,b,c]}=await prepare(t);
  await a.call('certificate-settings',{president2Name:'Angriff'},403);
  await admin.call('certificate-settings',{president2Name:'X'},422);
  await admin.call('certificate-settings',{president2Name:'Test\nName'},422);
  await a.call('election-start',{confirmation:'WAHL STARTEN'},403);
  await admin.call('election-start',{confirmation:'WAHL STARTEN'},403,{headers:{'X-CSRF-Token':'bad'}});
  await start(admin);const el=admin.state.election;
  await vote(a,el,a,422);await vote(admin,el,a,403);
  await close(admin,el,409);await vote(a,{...el,round:2},b,409);
  await a.call('election-vote',{...ballot(el),candidateId:b.id},403,{headers:{'X-CSRF-Token':'bad'}});
  await vote(a,el,b);await vote(a,el,c,409);
  for(const action of ['bingo','profile','rate','timer','slide'])await b.call(action,{},409);
  await admin.call('present',{targetId:a.id},409);await admin.call('reveal',{confirmation:'AUFLÖSEN'},409);
  await admin.call('delete-user',{targetId:a.id,confirmName:'Adele'},409);
  assert.equal((await request(app.url+'/presentation-upload',{headers:{Cookie:b.cookie}})).status,409);
  assert.equal((await request(app.url+'/slide.php',{headers:{Cookie:b.cookie}})).status,409);
  await b.call('logout',{});await b.call('login',{name:'Berta',password});assert.equal(b.state.election.canVote,true);
  const late=app.client();await late.call();await late.call('register',{name:'Später Gast',password,registrationPin:'0427'});
  assert.equal(late.state.election.canVote,false);assert.equal(late.state.election.total,4);
  await vote(late,el,b,403);await close(admin,el);assert.equal(admin.state.election.winner.id,b.id);
  await vote(c,el,a,409);
});

test('Wahl: nur Spitzenkandidaten in beliebig weiteren Stichwahlen; keine Losentscheidung; Reset räumt Wahl auf',async t=>{
  const {admin,guests:[a,b,c,d]}=await prepare(t);await start(admin);let el=admin.state.election;
  for(let round=1;round<=3;round++){
    await vote(a,el,b);await vote(b,el,a);await vote(c,el,a);await vote(d,el,b);
    assert.equal(d.state.election.status,'voting');assert.equal(d.state.election.round,round+1);
    assert.deepEqual(new Set(d.state.election.candidates.map(c=>c.id)),new Set([a.id,b.id]));
    assert.equal(d.state.election.voted,0);await vote(c,el,a,409);el=d.state.election;
  }
  await vote(c,el,c,422);await vote(c,el,a);await close(admin,el);assert.equal(admin.state.election.winner.id,a.id);
  await admin.call('reset',{confirmation:'ZURÜCKSETZEN',password});assert.equal(admin.state.election.status,'idle');
  assert.equal(admin.state.adminSettings.certificatePresident2Name,'Anna Präsidentin');
  await admin.call('factory-reset',{confirmation:'ALLES LÖSCHEN',password});
  await admin.call('setup',{name:'Neue Zentrale',password});assert.equal(admin.state.adminSettings.certificatePresident2Name,'');
});

test('Wahl: zwei Sitzungen können nur eine Stimme abgeben; einzelner Kandidat braucht keine verbotene Selbststimme',async t=>{
  const {app,admin,guests:[a,b]}=await prepare(t,['Adele','Berta']);
  const other=app.client();await other.call();await other.call('login',{name:'Adele',password});other.id=a.id;
  await admin.call('election-eligibility',{targetId:b.id,eligible:false});await start(admin);
  assert.equal(admin.state.election.total,1);await a.call();assert.equal(a.state.election.canVote,false);
  await vote(b,admin.state.election,a);assert.equal(b.state.election.status,'complete');
  // A new independent election with two login sessions for the same voter.
  const second=await prepare(t,['Adele','Berta','Carlo']);const [x,y]=second.guests;
  const alt=second.app.client();await alt.call();await alt.call('login',{name:'Adele',password});
  await start(second.admin);const el=second.admin.state.election;
  const results=await Promise.allSettled([vote(x,el,y),vote(alt,el,y)]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(results.filter(r=>r.status==='rejected'&&r.reason.actual===409).length,1);
  await second.admin.call();assert.equal(second.admin.state.election.voted,1);
});

test('Urkunde: nur eigene Ergebnisse nach vollständiger Freigabe, Präsident 1 aus Wahl und Präsident 2 aus Admin-Einstellung',async t=>{
  const {app,admin,guests}=await prepare(t,['Adele','Berta','Carlo','Dora','Emil','Fiona']);
  await pdf(app,null,401);await pdf(app,admin,403);await pdf(app,guests[0],409);
  await start(admin);await vote(guests[1],admin.state.election,guests[0]);await close(admin,admin.state.election);
  app.fixture({action:'ceremony-seed'});await admin.call('reveal',{confirmation:'AUFLÖSEN'});await pdf(app,guests[0],409);
  await finishCeremony(admin);await guests[0].call();assert.equal(guests[0].state.certificateAvailable,true);
  const data=app.fixture({action:'certificate-data',id:guests[0].id});
  assert.equal(data.president1,'Adele');assert.equal(data.president2,'Anna Präsidentin');
  assert.deepEqual(data.presentation,{rank:1,total:5});assert.deepEqual(data.words,{rank:1,total:6});
  const expectedDate=new Intl.DateTimeFormat('de-DE',{day:'numeric',month:'long',year:'numeric',timeZone:'Europe/Berlin'}).format(new Date());
  assert.equal(data.date,expectedDate);
  const spectator=app.fixture({action:'certificate-data',id:guests[5].id});assert.equal(spectator.presentation.rank,null);assert.equal(spectator.words.rank,4);
  const response=await pdf(app,guests[0],200,'/certificate?userId='+guests[1].id);
  assert.match(response.headers.get('content-type'),/application\/pdf/);assert.match(response.headers.get('cache-control'),/private, no-store/);
  const bytes=Buffer.from(await response.arrayBuffer());assert.equal(bytes.subarray(0,5).toString(),'%PDF-');
  assert.ok(bytes.length>10000 && bytes.length<200000);await writeFile(root+'/.runtime/certificate-integration.pdf',bytes);
  await admin.call('certificate-settings',{president2Name:'Neuer Präsident'});
  assert.equal(app.fixture({action:'certificate-data',id:guests[0].id}).president2,'Neuer Präsident');
  await guests[0].call('logout',{});await pdf(app,guests[0],401);
  assert.doesNotMatch(app.logs,/PHP (Warning|Fatal|Deprecated)/);
});
