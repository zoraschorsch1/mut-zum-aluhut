import test from 'node:test';
import assert from 'node:assert/strict';
import {server,finishCeremony} from './support.mjs';
const password='Die Bühne bleibt bis zum Schluss geheim 2026!';
async function prepare(t,{guests=true}={}){
  const app=await server();t.after(()=>app.close());
  const admin=app.client();await admin.call();await admin.call('setup',{name:'Zentrale',password});
  await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
  const clients=[];
  if(guests)for(const name of ['Adele','Berta','Carlo','Dora','Emil','Fiona']){const c=app.client();await c.call();await c.call('register',{name,password,registrationPin:'0427'});clients.push(c);}
  if(guests)app.fixture({action:'ceremony-seed'});
  return {app,admin,clients};
}
const step=(admin,kind,rank,status=200)=>admin.call('ceremony-step',{kind,rank,generation:admin.state.event.generation},status);

test('Siegerehrung: Abschluss sperrt den Abend, hält aber alle Plätze, Punkte und fremden Wörter zurück',async t=>{
  const {app,admin,clients}=await prepare(t);
  const guest=clients[0];await admin.call('reveal',{confirmation:'AUFLÖSEN'});
  for(const c of [admin,guest]){
    await c.call();assert.equal(c.state.event.revealed,true);assert.equal(c.state.results,undefined);
    assert.equal(c.state.ceremony.complete,false);
    for(const ranking of Object.values(c.state.ceremony.rankings)){
      assert.equal(ranking.step,0);assert.equal(ranking.all,undefined);
      for(const place of ranking.podium)assert.deepEqual(place,{rank:place.rank,revealed:false,winners:[]});
    }
    assert.doesNotMatch(JSON.stringify(c.state),/Geheim-Carlo|"averages"|"average"|"hits"/);
  }
  await guest.call('bingo',{index:1,marked:true},409);
  await guest.call('rate',{targetId:clients[1].state.me.id,scores:[10,10,10],guesses:['','','']},409);
  await admin.call('delete-user',{targetId:guest.state.me.id,confirmName:'Adele'},409);
  await admin.call('reveal',{confirmation:'AUFLÖSEN'},409);
  await admin.call('ceremony-finish',{generation:admin.state.event.generation},409);
  const stage=app.client();stage.cookie=admin.cookie;await stage.call('state&view=stage');
  for(const key of ['participants','ratings','pools','adminUsers','results'])assert.equal(stage.state[key],undefined);
  assert.equal(stage.state.me.words,undefined);assert.equal(stage.state.me.admin,false);
});

test('Siegerehrung: getrennte Rankings, Stufen 3–2–1 und mehrere Gewinner je Platz',async t=>{
  const {admin,clients}=await prepare(t);
  await admin.call('reveal',{confirmation:'AUFLÖSEN'});
  const guest=clients[5];
  for(const [rank,names] of [[3,['Emil']],[2,['Carlo','Dora']],[1,['Adele','Berta']]]){
    await step(admin,'presentation',rank);await guest.call();
    const ranking=guest.state.ceremony.rankings.presentation;
    assert.deepEqual(ranking.podium.find(p=>p.rank===rank).winners.map(p=>p.name),names);
    assert.equal(guest.state.ceremony.rankings.words.step,0);
    assert.equal(guest.state.results,undefined);
    for(const p of ranking.podium.filter(p=>p.rank<rank))assert.deepEqual(p.winners,[]);
  }
  for(const [rank,names] of [[3,['Emil']],[2,['Carlo','Dora']],[1,['Adele','Berta']]]){
    await step(admin,'words',rank);await guest.call();
    assert.deepEqual(guest.state.ceremony.rankings.words.podium.find(p=>p.rank===rank).winners.map(p=>p.name),names);
  }
  assert.equal(guest.state.results,undefined);
  await admin.call('ceremony-finish',{generation:admin.state.event.generation});await guest.call();
  assert.equal(guest.state.results.length,6);
  assert.deepEqual(guest.state.results.find(p=>p.name==='Berta').words,['Geheim-Berta-1','Geheim-Berta-2','Geheim-Berta-3']);
  assert.deepEqual(guest.state.ceremony.rankings.presentation.all.map(p=>p.rank),[1,1,2,2,3]);
  assert.deepEqual(guest.state.ceremony.rankings.words.all.map(p=>p.rank),[1,1,2,2,3,4]);
});

test('Siegerehrung: Berechtigungen, CSRF, veraltete Schritte und Abendgeneration werden geprüft',async t=>{
  const {app,admin,clients}=await prepare(t);
  const body={kind:'presentation',rank:3,generation:admin.state.event.generation};
  const anon=app.client();await anon.call();await anon.call('ceremony-step',body,401);
  await clients[0].call('ceremony-step',body,403);await step(admin,'presentation',3,409);
  await admin.call('reveal',{confirmation:'AUFLÖSEN'});
  await admin.call('ceremony-step',body,403,{headers:{'X-CSRF-Token':'wrong'}});
  await admin.call('ceremony-step',{...body,kind:[]},422);
  await step(admin,'presentation',1,409);await step(admin,'presentation',3);
  await step(admin,'presentation',3,409);assert.equal(admin.state.ceremony.rankings.presentation.step,1);
  await admin.call('ceremony-step',{...body,rank:2,generation:body.generation+1},409);
  await admin.call('ceremony-focus',{kind:'words',generation:body.generation});
  assert.equal(admin.state.ceremony.focus,'words');assert.equal(admin.state.ceremony.rankings.words.step,0);
  await admin.call('reset',{confirmation:'ZURÜCKSETZEN',password});
  assert.deepEqual(app.fixture({action:'ceremony-storage'}),[]);
  await admin.call('reveal',{confirmation:'AUFLÖSEN'});
  await admin.call('ceremony-step',body,409);
});

test('Siegerehrung: zwei Admin-Sitzungen können denselben Platz nicht doppelt weiterschalten',async t=>{
  const {app,admin}=await prepare(t,{guests:false});
  const other=app.client();await other.call();await other.call('login',{name:'Zentrale',password});
  await admin.call('reveal',{confirmation:'AUFLÖSEN'});await other.call();
  const settled=await Promise.allSettled([step(admin,'presentation',3),step(other,'presentation',3)]);
  assert.equal(settled.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(settled.filter(x=>x.status==='rejected'&&x.reason.actual===409).length,1);
  await admin.call();assert.equal(admin.state.ceremony.rankings.presentation.step,1);
});

test('Siegerehrung: leere und unbesetzte Podeste sowie gerundete Gleichstände sind definiert',async t=>{
  const {app,admin}=await prepare(t,{guests:false});
  const ranks=app.fixture({action:'ceremony-ranking',kind:'presentation',results:[{id:'a',name:'A',average:8.33333},{id:'b',name:'B',average:8.334},{id:'c',name:'C',average:7},{id:'d',name:'D',average:null}]});
  assert.deepEqual(ranks.map(r=>[r.rank,r.score]),[[1,8.33],[1,8.33],[2,7]]);
  await admin.call('reveal',{confirmation:'AUFLÖSEN'});await finishCeremony(admin);
  assert.deepEqual(admin.state.results,[]);
  for(const ranking of Object.values(admin.state.ceremony.rankings))for(const p of ranking.podium){assert.equal(p.revealed,true);assert.deepEqual(p.winners,[]);}
});

test('Siegerehrung: Wiederanmeldung hält Freigaben, abschließendes Löschen bereinigt den Ergebnis-Snapshot',async t=>{
  const {app,admin,clients}=await prepare(t);
  await admin.call('reveal',{confirmation:'AUFLÖSEN'});await step(admin,'presentation',3);
  const returning=app.client();await returning.call();await returning.call('login',{name:'Berta',password});
  assert.equal(returning.state.ceremony.rankings.presentation.step,1);
  assert.equal(returning.state.results,undefined);
  await step(admin,'presentation',2);await step(admin,'presentation',1);
  for(const rank of [3,2,1])await step(admin,'words',rank);
  await admin.call('ceremony-finish',{generation:admin.state.event.generation});
  const id=clients[4].state.me.id;
  await admin.call('delete-user',{targetId:id,confirmName:'Emil'});
  assert.equal(admin.state.results.length,5);
  assert.doesNotMatch(JSON.stringify(admin.state.ceremony),/Emil/);
  await admin.call('factory-reset',{confirmation:'ALLES LÖSCHEN',password});
  assert.deepEqual(app.fixture({action:'ceremony-storage'}),[]);
});

test('Siegerehrung: Bühnenansicht schützt auch abgeschlossene Ergebnisse vor anonymen und entzogenen Sitzungen',async t=>{
  const {app,admin,clients}=await prepare(t);
  const anon=app.client(),guest=clients[0],id=guest.state.me.id;
  const assertPrivate=state=>{
    for(const key of ['ceremony','results','participants','ratings','pools','adminUsers'])assert.equal(state[key],undefined);
  };
  await admin.call('reveal',{confirmation:'AUFLÖSEN'});
  for(const action of ['ceremony-step','ceremony-focus','ceremony-finish']){
    const body={kind:'words',rank:3,generation:admin.state.event.generation};
    await anon.call();await anon.call(action,body,401);
    await guest.call(action,body,403);
    await admin.call(action,body,403,{headers:{'X-CSRF-Token':'wrong'}});
  }
  await finishCeremony(admin);
  for(const view of ['state','state&view=stage']){
    await anon.call(view);assert.equal(anon.state.me,null);assertPrivate(anon.state);
  }
  await guest.call('state&view=stage');assert.ok(guest.state.ceremony.complete);
  assert.equal(guest.state.results,undefined);assert.equal(guest.state.me.words,undefined);
  const temporary='Vorläufige Bühnenpassphrase im Sicherheitstest 2026!';
  await admin.call('reset-user-password',{targetId:id,adminPassword:password,temporaryPassword:temporary,repeatPassword:temporary});
  for(const view of ['state','state&view=stage']){
    await guest.call(view);assert.equal(guest.state.me,null);assertPrivate(guest.state);
  }
  await guest.call('login',{name:'Adele',password:temporary});
  for(const view of ['state','state&view=stage']){
    await guest.call(view);assert.equal(guest.state.me.passwordChangeRequired,true);assertPrivate(guest.state);
    assert.equal(guest.state.me.words,undefined);
  }
  app.fixture({action:'age-session',sid:admin.sid,field:'last_activity',seconds:1801});
  await admin.call('state&view=stage');assert.equal(admin.state.me,null);assertPrivate(admin.state);
  assert.doesNotMatch(app.logs,/Vorläufige Bühnenpassphrase|Die Bühne bleibt|password_hash/);
});
