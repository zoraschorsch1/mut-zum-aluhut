import test from 'node:test';
import assert from 'node:assert/strict';
import {server,finishCeremony} from './support.mjs';

const password='Die Probe beginnt hinter roten Akten 2026!';
const registrationPin='0427';
test('Testabend unter der normalen Adresse: Start, Mitspielen, Auflösung und Reset',async t=>{
  const app=await server();t.after(()=>app.close());
  const admin=app.client(),friend=app.client(),visitor=app.client();
  await admin.call();await admin.call('setup',{name:'Zentrale',password});await visitor.call();
  const start={confirmation:'TESTABEND'};
  let ids;
  await t.test('Nur Admin, mit CSRF, Bestätigung und festgelegtem Registrierungscode',async()=>{
    await visitor.call('test-evening',start,401);
    await admin.call('test-evening',start,403,{headers:{'X-CSRF-Token':'wrong'}});
    await admin.call('test-evening',{confirmation:'falsch'},422);
    await admin.call('test-evening',start,409);
    assert.deepEqual(app.fixture({action:'test-evening-counts'}),{users:1,talks:0,ratings:0});
    await admin.call('registration-pin',{registrationPin});
  });
  await t.test('Vier Beispielpersonen, drei freigegebene Vorträge, neun Bewertungen; eigene Pools bleiben erhalten',async()=>{
    await admin.call('pools',{kind:'words',terms:['Eigene Liste','Bleibt erhalten','Keine Änderung']});
    await admin.call('test-evening',start);
    assert.equal(admin.state.event.testEvening,true);assert.equal(admin.state.event.registrationOpen,true);assert.equal(admin.state.event.revealed,false);
    assert.equal(admin.state.participants.length,4);assert.equal(admin.state.participants.filter(p=>p.presented).length,3);
    ids=Object.fromEntries(admin.state.participants.map(p=>[p.name.split(' ·')[0],p.id]));
    assert.equal(admin.state.event.currentId,null);assert.equal(admin.state.livePresentation,null);
    await admin.call('present',{targetId:ids.Fabian},409);
    assert.deepEqual(admin.state.pools.words,['Eigene Liste','Bleibt erhalten','Keine Änderung']);
    assert.deepEqual(app.fixture({action:'test-evening-counts'}),{users:5,talks:4,ratings:9});
    await visitor.call();assert.equal(visitor.state.event.testEvening,true);assert.equal(visitor.state.participants,undefined);
    await admin.call('test-evening',start,409);assert.equal(app.fixture({action:'test-evening-counts'}).users,5);
  });
  await t.test('Normale Registrierung mit PIN; Demo-Personen sind keine nutzbaren Standardkonten',async()=>{
    await friend.call();await friend.call('register',{name:'Alex',password},403);
    await friend.call('register',{name:'Alex',password,registrationPin});
    assert.equal(friend.state.me.admin,false);assert.equal(friend.state.me.words.length,3);assert.equal(friend.state.me.bingo.length,16);
    await friend.call('test-evening',start,403);
    const login=app.client();await login.call();
    await login.call('login',{name:'Fabian · Demo',password:'!disabled-test-account'},401);
    // Even a deliberately replaced sample hash cannot make the sample record a login account.
    app.fixture({action:'set-legacy-hash',name:'Fabian · Demo',password});
    await login.call('login',{name:'Fabian · Demo',password},401);
    await admin.call('test-evening',start,409);await friend.call();assert.equal(friend.state.me.name,'Alex');
  });
  await t.test('Vorträge und Fragerunde sind lesbar, geheime Wortlisten und fremde Bewertungen bleiben verborgen',async()=>{
    const fabian=friend.state.participants.find(p=>p.id===ids.Fabian);
    assert.match(fabian.testTalk.title,/Tauben/);assert.equal(fabian.testTalk.paragraphs.length,3);
    assert.match(fabian.testTalk.paragraphs.join(' '),/Heißluftfritteuse/);
    assert.ok(fabian.testTalk.question);assert.ok(fabian.testTalk.answer);
    assert.equal(fabian.words,undefined);assert.equal(friend.state.results,undefined);assert.deepEqual(friend.state.ratings,[]);
    const lea=friend.state.participants.find(p=>p.id===ids.Lea);assert.equal(lea.presented,false);assert.equal(lea.testTalk,undefined);
    await friend.call('rate',{targetId:ids.Lea,scores:[8,7,9],guesses:['','','']},409);
    await friend.call('rate',{targetId:ids.Fabian,scores:[8,7,9],guesses:['Taschenlampe','Heißluftfritteuse','Milchschaum']});
    await friend.call('bingo',{index:0,marked:true});assert.deepEqual(friend.state.me.marked,[0]);
    const other=app.client();await other.call();await other.call('register',{name:'Bea',password,registrationPin,isPresenter:false});
    await admin.call('certificate-settings',{president2Name:'Testminister'});await admin.call('election-start',{confirmation:'WAHL STARTEN'});
    const election=admin.state.election;assert.equal(election.total,2);assert.equal(election.candidates.length,2);
    await friend.call('election-vote',{electionId:election.id,round:election.round,candidateId:other.state.me.id});
    await admin.call('election-close',{electionId:election.id,round:election.round,confirmation:'RUNDE SCHLIESSEN'});
    const stage=app.client();stage.cookie=admin.cookie;await stage.call('state&view=stage');assert.equal(stage.state.stagePhase,'moderator');
    await admin.call('present',{targetId:ids.Lea});await friend.call();
    assert.ok(friend.state.participants.find(p=>p.id===ids.Lea).testTalk);
    await friend.call('rate',{targetId:ids.Lea,scores:[7,8,6],guesses:['','','']});
  });
  await t.test('Gemeinsame Auflösung berücksichtigt Beispielbewertungen und echte Testeingaben',async()=>{
    await admin.call('reveal',{confirmation:'AUFLÖSEN'});await finishCeremony(admin);await friend.call();
    const fabian=friend.state.results.find(r=>r.id===ids.Fabian),alex=friend.state.results.find(r=>r.name==='Alex');
    assert.equal(fabian.votes,4);assert.equal(fabian.bingoLines,1);assert.equal(alex.hits,3);
    assert.deepEqual(fabian.words,['Taschenlampe','Heißluftfritteuse','Milchschaum']);
    await friend.call('bingo',{index:1,marked:true},409);
    await friend.call('rate',{targetId:ids.Fabian,scores:[1,1,1],guesses:['','','']},409);
  });
  await t.test('Abend-Reset entfernt auch Testkennzeichnung und Beispieltexte; Admin und PIN bleiben',async()=>{
    await admin.call('reset',{confirmation:'ZURÜCKSETZEN',password});
    assert.equal(admin.state.event.testEvening,false);assert.equal(admin.state.event.registrationOpen,false);
    assert.equal(admin.state.participants.length,0);assert.equal(admin.state.me.admin,true);assert.equal(admin.state.adminSettings.registrationPinConfigured,true);
    assert.deepEqual(app.fixture({action:'test-evening-counts'}),{users:1,talks:0,ratings:0});
    await friend.call('bingo',{index:1,marked:true},401);
    await admin.call('test-evening',start);assert.equal(admin.state.participants.length,4);
    assert.notEqual(admin.state.event.currentId,ids.Fabian);
    await admin.call('factory-reset',{confirmation:'ALLES LÖSCHEN',password});
    assert.equal(admin.state.setupNeeded,true);assert.equal(admin.state.event.testEvening,false);
    assert.deepEqual(app.fixture({action:'test-evening-counts'}),{users:0,talks:0,ratings:0});
  });
});

test('Vorhandene Abenddaten werden beim Start nicht überschrieben',async t=>{
  const app=await server();t.after(()=>app.close());const admin=app.client(),guest=app.client();
  await admin.call();await admin.call('setup',{name:'Zentrale',password});await admin.call('registration-pin',{registrationPin});await admin.call('registration',{open:true});
  await guest.call();await guest.call('register',{name:'Bestehender Gast',password,registrationPin});
  const original=guest.state.me;app.fixture({action:'election-complete'});await admin.call('present',{targetId:original.id});
  await admin.call('test-evening',{confirmation:'TESTABEND'},409);await guest.call();
  assert.deepEqual(guest.state.me,{...original,presentation:{...original.presentation,locked:false,uploadLocked:true,participationLocked:true}});assert.equal(guest.state.event.testEvening,false);assert.equal(guest.state.event.currentId,original.id);
  assert.deepEqual(app.fixture({action:'test-evening-counts'}),{users:2,talks:0,ratings:0});
});

test('Fehler während des Starts rollen alle Teildaten zurück',async t=>{
  const app=await server();t.after(()=>app.close());const admin=app.client();
  await admin.call();await admin.call('setup',{name:'Mira · Demo',password});await admin.call('registration-pin',{registrationPin});
  await admin.call('test-evening',{confirmation:'TESTABEND'},409);
  await admin.call();assert.equal(admin.state.event.testEvening,false);assert.equal(admin.state.event.registrationOpen,false);
  assert.deepEqual(app.fixture({action:'test-evening-counts'}),{users:1,talks:0,ratings:0});
});
