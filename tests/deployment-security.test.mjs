import test from 'node:test';
import assert from 'node:assert/strict';
import {readdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {server,request as fetch} from './support.mjs';

const password='Kupferne Wolken reisen im November 2026!';
async function prepare(t,options={}) {
  const app=await server(options);t.after(()=>app.close());
  const admin=app.client();await admin.call();await admin.call('setup',{name:'Zentrale',password});
  await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
  return {app,admin};
}

test('VPS: unbekannte Hostnamen werden auch lokal vor Einrichtung und Sitzungen abgewiesen',async t=>{
  const app=await server();t.after(()=>app.close());
  for(const Host of ['evil.example','localhost.evil.example','evil@localhost','localhost/path']) {
    const r=await fetch(app.url+'/api.php',{headers:{Host}});
    assert.equal(r.status,421,Host);assert.equal(r.headers.get('set-cookie'),null);
  }
  assert.deepEqual((await readdir(app.storage)).sort(),['config.php','tmp']);
  const c=app.client();await c.call();assert.equal(c.state.setupNeeded,true);
});

test('VPS: HTTPS ohne öffentliche Domain bleibt geschlossen; nur konfigurierte Authority wird akzeptiert',async t=>{
  const missing=await server({local:false,https:true});t.after(()=>missing.close());
  const r=await fetch(missing.url+'/api.php');assert.equal(r.status,503);assert.equal(r.headers.get('set-cookie'),null);
  const app=await server({local:false,https:true,config:{public_origin:'https://party.example'}});t.after(()=>app.close());
  for(const Host of ['evil.example','party.example.evil','party.example:444','user@party.example']) {
    assert.equal((await fetch(app.url+'/api.php',{headers:{Host}})).status,421,Host);
  }
  for(const Host of ['party.example','PARTY.EXAMPLE','party.example:443']) {
    const c=app.client();await c.call('state',undefined,200,{headers:{Host}});
    assert.equal(c.state.localSetup,false);
  }
});

test('VPS: neue Sitzungen sind vor Dateierzeugung begrenzt; bestehende Zugänge bleiben erreichbar',async t=>{
  const {app,admin}=await prepare(t);
  const ip='198.51.100.31';
  for(let i=0;i<60;i++)await app.client(ip).call();
  const count=(await readdir(join(app.storage,'sessions'))).length;
  await app.client(ip).call('state',undefined,429);
  assert.equal((await readdir(join(app.storage,'sessions'))).length,count);
  app.fixture({action:'set-budget',scope:'new-session',identifier:'global',hits:300});
  const stranger=app.client('2001:db8::1');await stranger.call('state',undefined,429);
  assert.equal(stranger.lastResponse.headers.get('set-cookie'),null);
  await admin.call();assert.equal(admin.state.me.admin,true);
  const fake=app.client('198.51.100.32');fake.cookie=admin.cookie.split('=')[0]+'=nonexistentsession123456789';
  await fake.call('state',undefined,429);
  app.fixture({action:'expire-limits'});await stranger.call();assert.ok(stranger.state.csrf);
});

test('VPS: globales Hashbudget greift über IP- und Kontowechsel, ohne Spielbetrieb zu sperren',async t=>{
  const {app,admin}=await prepare(t);
  const c=app.client('203.0.113.30');await c.call();
  app.fixture({action:'set-budget',scope:'hash-work',identifier:'global',hits:89});
  await c.call('login',{name:'Unbekannt',password},401);
  c.ip='2001:db8::77';await c.call('login',{name:'AndererName',password},429);
  await admin.call('registration-pin',{registrationPin:'7823'},429);
  await admin.call('registration',{open:false});
  await admin.call();assert.equal(admin.state.me.admin,true);
  assert.equal(app.fixture({action:'pin-info',pin:'0427'}).matches,true);
  app.fixture({action:'expire-limits'});await c.call('login',{name:'Zentrale',password});
});

test('VPS: Teilnehmergrenze verhindert unbeschränktes Wachstum trotz bekanntem PIN',async t=>{
  const {app,admin}=await prepare(t,{config:{max_participants:4}});
  const clients=[];
  for(let i=0;i<4;i++) {
    const c=app.client();await c.call();await c.call('register',{name:'Gast '+i,password,registrationPin:'0427'});clients.push(c);
  }
  const extra=app.client();await extra.call();await extra.call('register',{name:'Zu viel',password,registrationPin:'0427'},409);
  await admin.call();assert.equal(admin.state.participants.length,4);
  await clients[0].call('logout',{});await clients[0].call('login',{name:'Gast 0',password});
  await admin.call('delete-user',{targetId:clients[3].state.me.id,confirmName:'Gast 3'});
  await extra.call('register',{name:'Nachrücker',password,registrationPin:'0427'});
});

test('VPS: zwei PHP-Prozesse können gemeinsame Budgets und eindeutige Registrierung nicht umgehen',async t=>{
  const {app,admin}=await prepare(t);
  const other=await server({config:{dsn:'sqlite:'+join(app.storage,'vsta.sqlite')}});t.after(()=>other.close());
  const a=app.client('198.51.100.51'),b=other.client('2001:db8::51');await a.call();await b.call();
  // Eight concurrent submissions, two independent PHP processes, one name.
  const requests=Array.from({length:8},(_,i)=>{
    const c=i%2?a:b;
    return fetch((i%2?app:other).url+'/api.php?action=register',{method:'POST',headers:{Cookie:c.cookie,'Content-Type':'application/json','X-CSRF-Token':c.state.csrf,'X-Test-Client-IP':c.ip},body:JSON.stringify({name:'Parallel',password,registrationPin:'0427'})});
  });
  const statuses=(await Promise.all(requests)).map(r=>r.status);
  assert.equal(statuses.filter(s=>s===200).length,1);
  assert.ok(statuses.every(s=>[200,403,409].includes(s)),JSON.stringify(statuses));
  await admin.call();assert.equal(admin.state.participants.length,1);
  // Fresh unauthenticated sessions avoid session-lock serialization.
  const c=app.client('198.51.100.52'),d=other.client('2001:db8::52');await c.call();await d.call();
  app.fixture({action:'set-budget',scope:'hash-work',identifier:'global',hits:89});
  const results=await Promise.all([[app,c],[other,d]].map(async([instance,client])=>fetch(instance.url+'/api.php?action=login',{method:'POST',headers:{Cookie:client.cookie,'Content-Type':'application/json','X-CSRF-Token':client.state.csrf,'X-Test-Client-IP':client.ip},body:JSON.stringify({name:'Unbekannt'+client.ip,password})})));
  assert.deepEqual(results.map(r=>r.status).sort(),[401,429]);
  app.fixture({action:'set-budget',scope:'auth',identifier:'global',hits:600});
  await c.call('login',{name:'NochAnders',password:{}},429);
  await admin.call();assert.equal(admin.state.me.admin,true);
});

test('VPS: gleichzeitiger Reset mischt keine Auflösung mit Wörtern des nächsten Abends',async t=>{
  const {app}=await prepare(t);
  const guest=app.client();await guest.call();await guest.call('register',{name:'Gast',password,registrationPin:'0427'});
  const originalWords=guest.state.me.words;
  const result=app.fixture({action:'snapshot-race'});
  assert.equal(result.snapshot.event.revealed,true);
  assert.equal(result.snapshot.event.generation,Number(result.before.generation));
  assert.deepEqual(result.snapshot.results[0].words,originalWords);
  assert.doesNotMatch(JSON.stringify(result.snapshot),/NEXT-EVENT-SECRET/);
  assert.equal(result.after.event.revealed,false);
  assert.equal(result.after.event.generation,result.snapshot.event.generation+1);
  assert.equal(result.after.results,undefined);
});

test('VPS: Eingabeformate, Methoden und private Pfade werden abgewehrt',async t=>{
  const {app,admin}=await prepare(t);
  await admin.call('name&name=%FF',undefined,422);
  await admin.call('registration',{open:false},415,{headers:{'Content-Type':'application/json-invalid'}});
  await admin.call('registration',{open:false},200,{headers:{'Content-Type':'Application/JSON; charset=utf-8'}});
  for(const method of ['PUT','PATCH','DELETE','OPTIONS']) await admin.call('state',undefined,405,{method});
  for(const path of ['/storage/vsta.sqlite','/app/config.php','/config.local.php','/.git/config','/.env','/tests/router.php','/tests/fixture.php','/%2e%2e/storage/vsta.sqlite','/api.php/extra']) {
    const r=await fetch(app.url+path);assert.equal(r.status,404,path);
  }
  assert.doesNotMatch(app.logs,/PHP Warning|Fatal error|Stack trace|VSTA (TypeError|PDOException)/);
  assert.match(app.logs,/VSTA audit .*"action":"registration-pin"/);
  assert.doesNotMatch(app.logs,/0427|Kupferne Wolken|password_hash|registrationPin/);
});

test('VPS: vollständige Ergebnismatrix passt auch an der konfigurierbaren Obergrenze in 128 MiB',async t=>{
  const {app}=await prepare(t,{config:{max_participants:200}});
  const metrics=app.fixture({action:'maximum-state'});
  assert.equal(metrics.participants,200);assert.equal(metrics.results,200);assert.equal(metrics.votes,199);
  assert.ok(metrics.peakMemoryBytes<128*1024*1024);
  t.diagnostic(JSON.stringify(metrics));
});

test('VPS: Produktionsprüfung meldet lokale Fehlkonfiguration ohne Datenänderung oder Geheimnis-Ausgabe',async t=>{
  const app=await server({config:{setup_token:'PRIVATE-PREFLIGHT-MARKER-1234567890123456789'}});t.after(()=>app.close());
  const filesBefore=await readdir(app.storage);
  const configBefore=await readFile(join(app.storage,'config.php'));
  const result=app.preflight();
  assert.equal(result.status,1);assert.equal(result.ok,false);
  assert.ok(result.checks.some(x=>x.check==='Public HTTPS origin configured'&&!x.ok));
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE-PREFLIGHT-MARKER/);
  assert.deepEqual(await readdir(app.storage),filesBefore);
  assert.deepEqual(await readFile(join(app.storage,'config.php')),configBefore);
});
