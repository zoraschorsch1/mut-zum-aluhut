import test from 'node:test';
import assert from 'node:assert/strict';
import {readdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {server,request} from './support.mjs';
const password='Die SSH Zentrale bleibt erreichbar 2026!';
const setupToken='PRIVATE-SSH-SETUP-TOKEN-12345678901234567890';
async function prepare(t,options={}){
  const app=await server(options);t.after(()=>app.close());
  const admin=app.client();await admin.call();await admin.call('setup',{name:'Zentrale',password,setupToken});
  await admin.call('registration-pin',{registrationPin:'0427'});
  await admin.call('test-evening',{confirmation:'TESTABEND'});
  const guest=app.client();await guest.call();await guest.call('register',{name:'Gast',password,registrationPin:'0427'});
  return {app,admin,guest};
}
test('SSH-Reset: Hilfe, falsche Argumente, fehlende Datenbank und Abbruch verändern keine Daten',async t=>{
  const empty=await server();t.after(()=>empty.close());const files=await readdir(empty.storage);
  assert.equal(empty.reset(['--help']).status,0);
  assert.equal(empty.reset(['all'],'ALLES LÖSCHEN\n').status,1);
  assert.deepEqual(await readdir(empty.storage),files);
  const {app,admin}=await prepare(t);const before=app.fixture({action:'reset-inspect'});
  for(const [args,input] of [[[], ''],[['factory'],''],[['all','--yes'],'ALLES LÖSCHEN\n'],[['all'],''],[['all'],'ABEND ZURÜCKSETZEN\n'],[['evening'],'ALLES LÖSCHEN\n']]){
    assert.equal(app.reset(args,input).status,2);assert.deepEqual(app.fixture({action:'reset-inspect'}),before);
  }
  await admin.call();assert.equal(admin.state.me.admin,true);
  assert.equal((await request(app.url+'/scripts/reset.php?mode=all')).status,404);
  await admin.call('cli-reset-all',{},404);
});
test('SSH-Abendreset: Admin und PIN bleiben, alle Sitzungen und Versuchssperren werden aufgehoben',async t=>{
  const {app,admin,guest}=await prepare(t);
  const other=app.client();await other.call();await other.call('login',{name:'Zentrale',password});
  await admin.call('pools',{kind:'words',terms:['Eigene Liste Eins','Eigene Liste Zwei','Eigene Liste Drei']});
  await admin.call('reveal',{confirmation:'AUFLÖSEN'});
  const before=app.fixture({action:'reset-inspect'}),hash=app.fixture({action:'hash-info',name:'Zentrale',password}).hash;
  app.fixture({action:'set-budget',scope:'hash-work',identifier:'global',hits:90});
  const result=app.reset(['evening'],'ABEND ZURÜCKSETZEN\n');assert.equal(result.status,0,result.stderr);
  assert.match(result.stderr,/cli-reset-evening/);assert.doesNotMatch(result.stdout+result.stderr,/Die SSH Zentrale|0427|password_hash/);
  const after=app.fixture({action:'reset-inspect'});
  assert.equal(after.users,1);assert.equal(after.talks,0);assert.equal(after.ratings,0);assert.equal(after.attempts,0);
  assert.equal(after.event.generation,before.event.generation+1);assert.equal(after.event.registration_open,0);assert.equal(after.event.revealed,0);
  assert.deepEqual(app.fixture({action:'ceremony-storage'}),[]);
  assert.equal(app.fixture({action:'hash-info',name:'Zentrale',password}).hash,hash);
  for(const client of [admin,other,guest]){await client.call();assert.equal(client.state.me,null);}
  await admin.call('login',{name:'Zentrale',password});assert.equal(admin.state.me.admin,true);
  assert.equal(admin.state.adminSettings.registrationPinConfigured,true);assert.equal(app.fixture({action:'pin-info',pin:'0427'}).matches,true);
  assert.equal(admin.state.pools.words.length,60);assert.equal(admin.state.event.testEvening,false);
});
test('SSH-Komplettreset: gesperrter Admin ist entbehrlich; Neueinrichtung bleibt durch Server-Schlüssel geschützt',async t=>{
  const {app,admin,guest}=await prepare(t,{local:false,https:true,config:{public_origin:'https://party.example',setup_token:setupToken}});
  const configBefore=await readFile(join(app.storage,'config.php')),oldId=admin.state.me.id;
  await admin.call('reveal',{confirmation:'AUFLÖSEN'});
  app.fixture({action:'set-budget',scope:'setup',identifier:'global',hits:8});
  app.fixture({action:'set-budget',scope:'auth',identifier:'global',hits:600});
  const result=app.reset(['all'],'ALLES LÖSCHEN\n');assert.equal(result.status,0,result.stderr);
  assert.doesNotMatch(result.stdout+result.stderr,/PRIVATE-SSH|Die SSH Zentrale|0427/);
  assert.deepEqual(await readFile(join(app.storage,'config.php')),configBefore);
  const after=app.fixture({action:'reset-inspect'});assert.equal(after.users,0);assert.equal(after.attempts,0);assert.deepEqual(after.accounts,[]);
  assert.deepEqual(app.fixture({action:'ceremony-storage'}),[]);
  for(const c of [admin,guest]){await c.call();assert.equal(c.state.me,null);assert.equal(c.state.setupNeeded,true);assert.equal(c.state.localSetup,false);}
  await admin.call('setup',{name:'Zentrale',password},403);
  await admin.call('setup',{name:'Zentrale',password,setupToken});assert.notEqual(admin.state.me.id,oldId);
  assert.equal(admin.state.adminSettings.registrationPinConfigured,false);await guest.call();assert.equal(guest.state.me,null);
});
test('SSH-Komplettreset: öffentliche Installation ohne privaten Einrichtungsschlüssel bleibt unverändert',async t=>{
  const {app}=await prepare(t,{config:{public_origin:'https://party.example'}});
  const before=app.fixture({action:'reset-inspect'});
  const result=app.reset(['all'],'ALLES LÖSCHEN\n');assert.equal(result.status,1);assert.match(result.stderr,/setup_token/);
  assert.deepEqual(app.fixture({action:'reset-inspect'}),before);
});
test('SSH-Reset: Datenbankfehler rollen Löschungen, Sitzungsentzug und Sperren gemeinsam zurück',async t=>{
  const {app,admin,guest}=await prepare(t);app.fixture({action:'reset-failure'});
  const before=app.fixture({action:'reset-inspect'});
  const result=app.reset(['all'],'ALLES LÖSCHEN\n');assert.equal(result.status,1);
  assert.doesNotMatch(result.stderr,/RESET-ROLLBACK-SECRET|Stack trace|PDOException|Die SSH Zentrale/);
  assert.deepEqual(app.fixture({action:'reset-inspect'}),before);
  await admin.call();await guest.call();assert.equal(admin.state.me.admin,true);assert.equal(guest.state.me.name,'Gast');
});
