import test from 'node:test';
import assert from 'node:assert/strict';
import {server} from './support.mjs';
const password='Erst die Moderatorwahl 2026!';
test('Vortragsstart: Wahlpflicht vor Start, während Wahl/Stichwahl, nach Reset und für bestehende Abende',async t=>{
 const app=await server();t.after(()=>app.close());const admin=app.client();
 await admin.call();await admin.call('setup',{name:'Zentrale',password});await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
 const guests=[];for(const name of ['Adele','Berta','Carlo','Dora']){const c=app.client();await c.call();await c.call('register',{name,password,registrationPin:'0427'});c.id=c.state.me.id;guests.push(c);}
 const [a,b,c,d]=guests;
 await admin.call('present',{targetId:a.id,election:{status:'complete'},moderatorChosen:true},409);
 await admin.call();assert.equal(admin.state.event.currentId,null);assert.equal(admin.state.livePresentation,null);
 assert.ok(admin.state.participants.every(p=>!p.presented));assert.equal(app.fixture({action:'timer-inspect'}).count,0);
 await admin.call('present',{targetId:null}); // Pausing remains available, even before a choice exists.
 await admin.call('certificate-settings',{president2Name:'Testminister'});await admin.call('election-start',{confirmation:'WAHL STARTEN'});
 const el=admin.state.election;await admin.call('present',{targetId:a.id},409);
 for(const [voter,target]of [[a,b],[b,a],[c,a],[d,b]])await voter.call('election-vote',{electionId:el.id,round:el.round,candidateId:target.id});
 await admin.call();assert.equal(admin.state.election.round,2);assert.equal(admin.state.election.status,'voting');
 await admin.call('present',{targetId:a.id},409);
 await c.call('election-vote',{electionId:el.id,round:2,candidateId:a.id});
 await admin.call('election-close',{electionId:el.id,round:2,confirmation:'RUNDE SCHLIESSEN'});
 await admin.call('present',{targetId:a.id});assert.equal(admin.state.livePresentation.userId,a.id);
 await admin.call('present',{targetId:b.id});const live=admin.state.livePresentation;
 // Model an already-running pre-update evening with no completed election.
 app.fixture({action:'election-clear'});
 await admin.call('present',{targetId:c.id},409);await admin.call();
 assert.deepEqual(admin.state.livePresentation,live);assert.equal(admin.state.event.currentId,b.id);
 await admin.call('present',{targetId:null});assert.equal(admin.state.livePresentation,null);
 await admin.call('present',{targetId:c.id},409);
 await admin.call('reset',{confirmation:'ZURÜCKSETZEN',password});await admin.call('registration',{open:true});
 const next=app.client();await next.call();await next.call('register',{name:'Nächster Abend',password,registrationPin:'0427'});
 await admin.call('present',{targetId:next.state.me.id},409);await admin.call();
 assert.equal(admin.state.election.status,'idle');assert.equal(admin.state.livePresentation,null);
});
