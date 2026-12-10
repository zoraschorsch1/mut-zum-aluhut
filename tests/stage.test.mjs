import test from 'node:test';
import assert from 'node:assert/strict';
import {server,finishCeremony} from './support.mjs';
const password='Gemeinsame Buehne 2026!';
test('Gemeinsame Bühne: persistente Phasen, Wahlsieger, Vorträge, Pausen, Siegerehrung und Zugriffsschutz',async t=>{
 const app=await server();t.after(()=>app.close());
 const admin=app.client();await admin.call();await admin.call('setup',{name:'Zentrale',password});
 await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
 const guests=[];for(const name of ['Adele','Berta','Carlo']){const c=app.client();await c.call();await c.call('register',{name,password,registrationPin:'0427'});c.id=c.state.me.id;guests.push(c);}
 const [a,b]=guests,stage=app.client();stage.cookie=admin.cookie;
 const phase=async expected=>{
  await stage.call('state&view=stage');assert.equal(stage.state.stagePhase,expected);
  for(const key of ['adminUsers','adminSettings','pools','ratings','participants','results'])assert.equal(stage.state[key],undefined);
  assert.equal(stage.state.me.words,undefined);assert.equal(stage.state.me.admin,false);
 };
 await phase('waiting');
 await admin.call('certificate-settings',{president2Name:'Anna Präsidentin'});await admin.call('election-start',{confirmation:'WAHL STARTEN'});await phase('election');
 const guestStage=app.client();guestStage.cookie=a.cookie;await guestStage.call('state&view=stage');
 assert.equal(guestStage.state.stagePhase,'election');assert.equal(guestStage.state.election.votes,undefined);assert.equal(guestStage.state.participants,undefined);
 const e=admin.state.election;await b.call('election-vote',{electionId:e.id,round:e.round,candidateId:a.id});
 await admin.call('election-close',{electionId:e.id,round:e.round,confirmation:'RUNDE SCHLIESSEN'});await phase('moderator');
 assert.equal(stage.state.election.winner.name,'Adele');
 // A fresh TV session gets the same phase; no browser-local progress flag.
 const fresh=app.client();await fresh.call();await fresh.call('login',{name:'Berta',password});await fresh.call('state&view=stage');assert.equal(fresh.state.stagePhase,'moderator');
 await admin.call('present',{targetId:a.id});await phase('presentation');assert.equal(stage.state.livePresentation.userId,a.id);
 await admin.call('present',{targetId:null});await phase('pause');assert.equal(stage.state.livePresentation,null);
 await admin.call('present',{targetId:b.id});await phase('presentation');
 await admin.call('reveal',{confirmation:'AUFLÖSEN'});await phase('ceremony');assert.equal(stage.state.livePresentation,null);assert.equal(stage.state.ceremony.complete,false);
 await finishCeremony(admin);await phase('ceremony');assert.equal(stage.state.ceremony.complete,true);
 const anon=app.client();await anon.call('state&view=stage');assert.equal(anon.state.stagePhase,undefined);assert.equal(anon.state.election,undefined);
 await admin.call('reset-user-password',{targetId:a.id,adminPassword:password,temporaryPassword:'Vorlaeufige Buehne 2026!',repeatPassword:'Vorlaeufige Buehne 2026!'});
 await guestStage.call('state&view=stage');assert.equal(guestStage.state.stagePhase,undefined);
 await a.call();await a.call('login',{name:'Adele',password:'Vorlaeufige Buehne 2026!'});await a.call('state&view=stage');assert.equal(a.state.me.passwordChangeRequired,true);assert.equal(a.state.stagePhase,undefined);
 await admin.call('reset',{confirmation:'ZURÜCKSETZEN',password});stage.cookie=admin.cookie;await phase('waiting');assert.equal(stage.state.election.status,'idle');
});
